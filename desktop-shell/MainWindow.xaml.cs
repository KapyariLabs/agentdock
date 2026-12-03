using System.Diagnostics;
using System.IO;
using System.Net.Http;
using System.Runtime.InteropServices;
using System.Text.Json;
using System.Windows;
using System.Windows.Interop;
using Microsoft.Web.WebView2.Core;
using Microsoft.Win32;

namespace KapyariHub;

public partial class MainWindow : Window
{
    private const string HubBase = "http://127.0.0.1:17440";
    private static readonly HttpClient Http = new() { Timeout = TimeSpan.FromSeconds(2) };

    [DllImport("dwmapi.dll")]
    private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int attrValue, int attrSize);

    // Keep a maximised borderless window inside the work area so it never covers the taskbar.
    [StructLayout(LayoutKind.Sequential)] private struct POINT { public int X, Y; }
    [StructLayout(LayoutKind.Sequential)] private struct RECT { public int Left, Top, Right, Bottom; }
    [StructLayout(LayoutKind.Sequential)] private struct MINMAXINFO { public POINT ptReserved, ptMaxSize, ptMaxPosition, ptMinTrackSize, ptMaxTrackSize; }
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Auto)] private struct MONITORINFO { public int cbSize; public RECT rcMonitor, rcWork; public int dwFlags; }
    [DllImport("user32.dll")] private static extern IntPtr MonitorFromWindow(IntPtr hwnd, int flags);
    [DllImport("user32.dll", CharSet = CharSet.Auto)] private static extern bool GetMonitorInfo(IntPtr hMonitor, ref MONITORINFO info);
    [DllImport("user32.dll")] private static extern bool ReleaseCapture();
    [DllImport("user32.dll")] private static extern IntPtr SendMessage(IntPtr hwnd, int msg, IntPtr wp, IntPtr lp);
    [DllImport("user32.dll")] private static extern bool GetCursorPos(out POINT p);

    private static IntPtr WndProc(IntPtr hwnd, int msg, IntPtr wParam, IntPtr lParam, ref bool handled)
    {
        if (msg == 0x0024) // WM_GETMINMAXINFO
        {
            var mmi = Marshal.PtrToStructure<MINMAXINFO>(lParam);
            var mon = MonitorFromWindow(hwnd, 2); // MONITOR_DEFAULTTONEAREST
            var info = new MONITORINFO { cbSize = Marshal.SizeOf<MONITORINFO>() };
            if (mon != IntPtr.Zero && GetMonitorInfo(mon, ref info))
            {
                mmi.ptMaxPosition.X = info.rcWork.Left - info.rcMonitor.Left;
                mmi.ptMaxPosition.Y = info.rcWork.Top - info.rcMonitor.Top;
                mmi.ptMaxSize.X = info.rcWork.Right - info.rcWork.Left;
                mmi.ptMaxSize.Y = info.rcWork.Bottom - info.rcWork.Top;
                Marshal.StructureToPtr(mmi, lParam, true);
            }
        }
        return IntPtr.Zero;
    }

    public MainWindow()
    {
        InitializeComponent();
        SourceInitialized += OnSourceInitialized;
        StateChanged += OnStateChanged;
        Loaded += OnLoaded;
    }

    private void OnSourceInitialized(object? sender, EventArgs e)
    {
        var hwnd = new WindowInteropHelper(this).Handle;
        HwndSource.FromHwnd(hwnd)?.AddHook(WndProc);
        int dark = 1;
        DwmSetWindowAttribute(hwnd, 20, ref dark, sizeof(int)); // DWMWA_USE_IMMERSIVE_DARK_MODE
        int round = 2;
        DwmSetWindowAttribute(hwnd, 33, ref round, sizeof(int)); // DWMWCP_ROUND
    }

    private void OnStateChanged(object? sender, EventArgs e)
    {
        // Prevent maximized window from bleeding past taskbar edge when WindowStyle=None
        RootGrid.Margin = new Thickness(0);
        if (WebView.CoreWebView2 != null)
        {
            var payload = JsonSerializer.Serialize(new
            {
                type = "windowState",
                maximized = WindowState == WindowState.Maximized
            });
            WebView.CoreWebView2.PostWebMessageAsJson(payload);
        }
    }

    private async void OnLoaded(object sender, RoutedEventArgs e)
    {
        try
        {
            await EnsureHubRunningAsync();
            SplashStatus.Text = "Starting studio…";

            var userDataDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "AgentDock", "webview2");
            Directory.CreateDirectory(userDataDir);

            var env = await CoreWebView2Environment.CreateAsync(null, userDataDir);
            await WebView.EnsureCoreWebView2Async(env);

            var settings = WebView.CoreWebView2.Settings;
            settings.AreDefaultContextMenusEnabled = true;
            settings.AreDevToolsEnabled = true;
            settings.IsStatusBarEnabled = false;
            settings.IsZoomControlEnabled = true;

            WebView.CoreWebView2.WebMessageReceived += OnWebMessageReceived;
            WebView.CoreWebView2.NewWindowRequested += (_, args) =>
            {
                args.Handled = true;
                OpenExternalUrl(args.Uri);
            };
            WebView.CoreWebView2.NavigationCompleted += async (_, _) =>
            {
                // The page posts "splashUp" once its own identical splash is drawn; this is only a fallback.
                await Task.Delay(1500);
                HideSplash();
            };

            WebView.CoreWebView2.Navigate($"{HubBase}/desktop/");
        }
        catch (Exception ex)
        {
            SplashStatus.Text = $"AgentDock could not start: {ex.Message}";
            SplashStatus.Visibility = Visibility.Visible;
        }
    }

    private async Task EnsureHubRunningAsync()
    {
        if (await IsHubAliveAsync()) return;

        SplashStatus.Text = "Starting local hub daemon…";
        var hubServer = ResolveHubServerPath();
        if (hubServer == null)
        {
            throw new FileNotFoundException("Could not find server.mjs for Kapyari Chrome Hub.");
        }

        var psi = new ProcessStartInfo
        {
            FileName = "node",
            Arguments = $"\"{hubServer}\"",
            WorkingDirectory = Path.GetDirectoryName(hubServer)!,
            CreateNoWindow = true,
            UseShellExecute = false,
            WindowStyle = ProcessWindowStyle.Hidden,
        };
        Process.Start(psi);

        for (int i = 0; i < 30; i++)
        {
            await Task.Delay(200);
            if (await IsHubAliveAsync()) return;
        }
        throw new TimeoutException("Local hub daemon did not respond on 127.0.0.1:17440.");
    }

    private static async Task<bool> IsHubAliveAsync()
    {
        try
        {
            using var res = await Http.GetAsync($"{HubBase}/api/health");
            return res.IsSuccessStatusCode;
        }
        catch
        {
            return false;
        }
    }

    private static string? ResolveHubServerPath()
    {
        var dir = AppContext.BaseDirectory;
        for (int i = 0; i < 5 && !string.IsNullOrEmpty(dir); i++)
        {
            var candidate = Path.Combine(dir, "server.mjs");
            if (File.Exists(candidate)) return candidate;
            dir = Directory.GetParent(dir)?.FullName;
        }
        return null;
    }

    private bool _splashGone;
    private void HideSplash()
    {
        if (_splashGone) return;
        _splashGone = true;
        var fade = new System.Windows.Media.Animation.DoubleAnimation(1, 0, TimeSpan.FromMilliseconds(160));
        fade.Completed += (_, _) => SplashOverlay.Visibility = Visibility.Collapsed;
        SplashOverlay.BeginAnimation(UIElement.OpacityProperty, fade);
    }

    private void OnWebMessageReceived(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        try
        {
            using var doc = JsonDocument.Parse(e.WebMessageAsJson);
            var root = doc.RootElement;
            var type = root.TryGetProperty("type", out var t) ? t.GetString() : "";
            var reqId = root.TryGetProperty("reqId", out var r) && r.ValueKind == JsonValueKind.Number ? r.GetInt32() : 0;

            switch (type)
            {
                case "splashUp":
                    HideSplash();
                    _ = EnsureBrowserAsync(null);
                    break;
                case "browser":
                    _ = HandleBrowserAsync(root);
                    break;
                case "theme":
                    ApplyTheme(root.TryGetProperty("light", out var lt) && lt.ValueKind == JsonValueKind.True);
                    break;
                case "minimize":
                    WindowState = WindowState.Minimized;
                    break;
                case "maximize":
                    WindowState = WindowState == WindowState.Maximized ? WindowState.Normal : WindowState.Maximized;
                    break;
                case "close":
                    Close();
                    break;
                case "drag":
                    // WebView2 owns the mouse, so WPF DragMove often does nothing. Hand the press to Windows as a title-bar drag.
                    try
                    {
                        var h = new WindowInteropHelper(this).Handle;
                        if (WindowState == WindowState.Maximized && GetCursorPos(out var pt))
                        {
                            var frac = root.TryGetProperty("fx", out var fx) && fx.ValueKind == JsonValueKind.Number ? fx.GetDouble() : 0.5;
                            var dpi = System.Windows.Media.VisualTreeHelper.GetDpi(this).DpiScaleX;
                            WindowState = WindowState.Normal;
                            Left = pt.X / dpi - Width * frac;
                            Top = pt.Y / dpi - 20;
                        }
                        ReleaseCapture();
                        SendMessage(h, 0xA1, (IntPtr)2, IntPtr.Zero);
                    }
                    catch { }
                    break;
                case "openExternal":
                    if (root.TryGetProperty("url", out var u)) OpenExternalUrl(u.GetString());
                    break;
                case "pickFolder":
                    var initial = root.TryGetProperty("initial", out var initProp) ? initProp.GetString() : Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
                    var dlg = new OpenFolderDialog
                    {
                        Title = "Choose Working Directory for Agent",
                        InitialDirectory = Directory.Exists(initial) ? initial! : Environment.GetFolderPath(Environment.SpecialFolder.UserProfile)
                    };
                    string? picked = dlg.ShowDialog(this) == true ? dlg.FolderName : null;
                    if (reqId > 0)
                    {
                        WebView.CoreWebView2.PostWebMessageAsJson(JsonSerializer.Serialize(new
                        {
                            reqId,
                            path = picked
                        }));
                    }
                    break;
            }
        }
        catch
        {
            // Ignore malformed messages
        }
    }

    // ---------- built-in browser ----------
    // Its own profile and a local debugging port, so the hub can copy Chrome sign-ins into it
    // and agents can drive it instead of the user's Chrome. Port is only reachable from this PC.
    private const int BrowserDebugPort = 17450;
    private static readonly string BrowserDataDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "AgentDock", "browser");
    private const string MobileUa = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
    private const string TabletUa = "Mozilla/5.0 (Linux; Android 14; Pixel Tablet) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
    private Task? _browserInit;
    private string _desktopUa = "";
    private string _wantUrl = "";

    private Task EnsureBrowserAsync(string? firstUrl)
    {
        if (!string.IsNullOrEmpty(firstUrl) && string.IsNullOrEmpty(_wantUrl)) _wantUrl = firstUrl;
        return _browserInit ??= InitBrowserAsync();
    }

    private async Task InitBrowserAsync()
    {
        try
        {
            Directory.CreateDirectory(BrowserDataDir);
            var opts = new CoreWebView2EnvironmentOptions($"--remote-debugging-port={BrowserDebugPort} --remote-allow-origins=http://127.0.0.1:17440");
            var env = await CoreWebView2Environment.CreateAsync(null, BrowserDataDir, opts);
            await BrowserView.EnsureCoreWebView2Async(env);
            var core = BrowserView.CoreWebView2;
            _desktopUa = core.Settings.UserAgent;
            core.Settings.IsZoomControlEnabled = false;
            core.Settings.IsStatusBarEnabled = true;
            core.Settings.AreDevToolsEnabled = true;
            core.Settings.IsPasswordAutosaveEnabled = true;
            core.Settings.IsGeneralAutofillEnabled = true;
            // Links that want a new window open right here, like a single-tab browser.
            core.NewWindowRequested += (_, a) => { a.Handled = true; core.Navigate(a.Uri); };
            core.NavigationStarting += (_, _) => PostBrowserState(true);
            core.NavigationCompleted += (_, _) => PostBrowserState(false);
            core.SourceChanged += (_, _) => PostBrowserState(null);
            core.DocumentTitleChanged += (_, _) => PostBrowserState(null);
            core.HistoryChanged += (_, _) => PostBrowserState(null);
            core.Navigate(string.IsNullOrEmpty(_wantUrl) ? "https://www.google.com/" : _wantUrl);
            await AddChatViewsAsync(env);
        }
        catch (Exception ex)
        {
            _browserInit = null;
            Debug.WriteLine("Browser failed: " + ex.Message);
        }
    }

    // Hidden pages that ChatGPT-on-the-website chats run in, so they never need the user's Chrome.
    // They share the built-in browser's sign-ins; the hub finds them by window.__adChat over the debugging port.
    private const int ChatViewCount = 2;
    private async Task AddChatViewsAsync(CoreWebView2Environment env)
    {
        for (var i = 1; i <= ChatViewCount; i++)
        {
            try
            {
                var v = new Microsoft.Web.WebView2.Wpf.WebView2 { Visibility = Visibility.Collapsed, Width = 1280, Height = 900, HorizontalAlignment = HorizontalAlignment.Left, VerticalAlignment = VerticalAlignment.Top };
                RootGrid.Children.Insert(0, v);
                await v.EnsureCoreWebView2Async(env);
                var c = v.CoreWebView2;
                c.Settings.AreDefaultContextMenusEnabled = false;
                c.NewWindowRequested += (_, a) => { a.Handled = true; c.Navigate(a.Uri); };
                await c.AddScriptToExecuteOnDocumentCreatedAsync($"window.__adChat = {i};");
                c.Navigate("about:blank");
            }
            catch (Exception ex) { Debug.WriteLine("Chat view failed: " + ex.Message); }
        }
    }

    private bool _browserLoading;
    private void PostBrowserState(bool? loading)
    {
        var core = BrowserView.CoreWebView2;
        if (core == null || WebView.CoreWebView2 == null) return;
        if (loading.HasValue) _browserLoading = loading.Value;
        WebView.CoreWebView2.PostWebMessageAsJson(JsonSerializer.Serialize(new
        {
            type = "browserState",
            url = core.Source,
            title = core.DocumentTitle,
            loading = _browserLoading,
            canBack = core.CanGoBack,
            canFwd = core.CanGoForward,
        }));
    }

    private async Task HandleBrowserAsync(JsonElement m)
    {
        var op = m.TryGetProperty("op", out var o) ? o.GetString() : "";
        var url = m.TryGetProperty("url", out var u) ? u.GetString() : null;
        if (op == "hide")
        {
            BrowserView.Visibility = Visibility.Collapsed;
            return;
        }
        await EnsureBrowserAsync(url);
        var core = BrowserView.CoreWebView2;
        if (core == null) return;
        switch (op)
        {
            case "show":
                PlaceBrowser(m);
                break;
            case "navigate":
                if (!string.IsNullOrWhiteSpace(url) && (url.StartsWith("http://", StringComparison.OrdinalIgnoreCase) || url.StartsWith("https://", StringComparison.OrdinalIgnoreCase)))
                    core.Navigate(url);
                break;
            case "back": if (core.CanGoBack) core.GoBack(); break;
            case "forward": if (core.CanGoForward) core.GoForward(); break;
            case "reload": core.Reload(); break;
            case "stop": core.Stop(); break;
        }
    }

    private string _lastUa = "";
    private void PlaceBrowser(JsonElement m)
    {
        double N(string k) => m.TryGetProperty(k, out var v) && v.ValueKind == JsonValueKind.Number ? v.GetDouble() : 0;
        // The page measures in CSS pixels; the page's own zoom turns those into window units.
        var z = WebView.ZoomFactor <= 0 ? 1 : WebView.ZoomFactor;
        double x = N("x") * z, y = N("y") * z, w = N("w") * z, h = N("h") * z;
        double dw = N("deviceW"), dh = N("deviceH");
        bool mobile = m.TryGetProperty("mobile", out var mb) && mb.ValueKind == JsonValueKind.True;
        double scale = 1;
        if (dw > 0 && dh > 0)
        {
            // Show the real device screen size, scaled down to fit the box and centred in it.
            scale = Math.Min(1, Math.Min(w / dw, h / dh));
            var vw = dw * scale; var vh = dh * scale;
            x += (w - vw) / 2; w = vw; h = vh;
        }
        if (w < 20 || h < 20) { BrowserView.Visibility = Visibility.Collapsed; return; }
        BrowserView.Margin = new Thickness(Math.Round(x), Math.Round(y), 0, 0);
        BrowserView.Width = Math.Round(w);
        BrowserView.Height = Math.Round(h);
        if (Math.Abs(BrowserView.ZoomFactor - scale) > 0.001) BrowserView.ZoomFactor = scale;
        var core = BrowserView.CoreWebView2;
        var ua = !mobile ? _desktopUa : dw < 600 ? MobileUa : TabletUa;
        if (core != null && ua != _lastUa)
        {
            var reload = !string.IsNullOrEmpty(_lastUa);
            _lastUa = ua;
            core.Settings.UserAgent = ua;
            if (reload) core.Reload();
        }
        BrowserView.Visibility = Visibility.Visible;
    }

    private void ApplyTheme(bool light)
    {
        var hwnd = new WindowInteropHelper(this).Handle;
        int dark = light ? 0 : 1;
        DwmSetWindowAttribute(hwnd, 20, ref dark, sizeof(int));
        var bg = (System.Windows.Media.Color)System.Windows.Media.ColorConverter.ConvertFromString(light ? "#FBFBFC" : "#060609");
        var brush = new System.Windows.Media.SolidColorBrush(bg);
        Background = brush;
        RootGrid.Background = brush;
        WebView.DefaultBackgroundColor = System.Drawing.Color.FromArgb(255, bg.R, bg.G, bg.B);
    }

    private static void OpenExternalUrl(string? url)
    {
        if (string.IsNullOrWhiteSpace(url)) return;
        if (!url.StartsWith("https://", StringComparison.OrdinalIgnoreCase) &&
            !url.StartsWith("http://", StringComparison.OrdinalIgnoreCase)) return;
        try
        {
            Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
        }
        catch { }
    }
}
