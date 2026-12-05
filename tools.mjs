const str = (description, maxLength = 8000) => ({ type: 'string', description, maxLength });
const optInt = (description, minimum = 0) => ({ type: 'integer', description, minimum });
const optBool = (description) => ({ type: 'boolean', description });
const schema = (properties = {}, required = []) => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
});
const tool = (name, description, properties = {}, required = []) => ({
  name,
  description,
  inputSchema: schema(properties, required),
});

export const tools = [
  tool('hub_status', 'See Chrome connection status, all connected agents, open tabs with claims/shares, and team counts.'),

  // Cards in the AgentDock chat: the user answers with a click.
  tool(
    'ask_user',
    'Show the user a card in the AgentDock chat with a question and buttons, and wait for their click. Use this whenever you need a decision or an OK instead of stopping. Returns { answer }.',
    {
      question: str('Short question in plain words', 400),
      options: { type: 'array', items: { type: 'string' }, description: 'Button labels, best choice first (2-4). Leave out for Yes / No.' },
      detail: str('Optional one or two lines of context', 1200),
    },
    ['question']
  ),
  tool(
    'request_access',
    'Ask the user for access you do not have (to change files, run commands, use a folder, push, publish). Shows an Allow / Deny card and waits. If allowed in a restricted chat, the chat is switched to Bypass and you are re-run after this reply to carry on. Returns { granted }.',
    {
      what: str('What you need, e.g. "Edit files in C:\Projects\my-site"', 300),
      why: str('One line on why', 600),
    },
    ['what']
  ),
  tool(
    'set_checklist',
    'Show or update a live checklist of your steps for this task in the AgentDock chat. Send the whole list each time. Prefix each step with "[x] " when done, "[>] " for the one you are on now; no prefix = not started.',
    { steps: { type: 'array', items: { type: 'string' }, description: 'Every step, in order' } },
    ['steps']
  ),
  tool(
    'show_user_page',
    'Open a page in the AgentDock built-in browser panel so the user can see it (a preview of what you built, a page you found). width_percent sets how much of the window the panel takes (30-85); use 60-75 for wide pages.',
    { url: str('Page to show (http, https or localhost)', 2048), width_percent: optInt('Panel width as % of the window, 30-85', 30) },
    ['url']
  ),
  tool(
    'approval_prompt',
    'Internal: AgentDock uses this to ask the user before a tool runs. Do not call it yourself.',
    { tool_name: str('Tool name', 200), input: { type: 'object', description: 'Tool input' }, tool_use_id: str('Tool use id', 200) },
    ['tool_name']
  ),

  // Coordinator (only the AgentDock Coordinator chat can use these)
  tool('coord_chats', 'Coordinator only: live board of every AgentDock chat (id, title, agent, working/idle/error/waiting, queue, one-line summary) plus the agents that are ready.', { limit: optInt('How many chats, newest and busy first (default 25, max 60)', 1) }),
  tool('coord_read', 'Coordinator only: read the latest messages and current steps of one chat.', { chat_id: str('Chat id from coord_chats', 40), last: optInt('How many recent messages (default 12, max 40)', 1) }, ['chat_id']),
  tool('coord_send', 'Coordinator only: send a message into a chat. If its agent is busy the message queues; now=true stops the current reply and sends this next.', { chat_id: str('Chat id from coord_chats', 40), text: str('What to tell that agent', 4000), now: optBool('Stop its current reply and send straight away') }, ['chat_id', 'text']),
  tool('coord_allow', 'Coordinator only: ask the user with one popup to turn on Bypass permissions for chats that keep waiting for permission (so they can edit files, run commands and use Chrome without asking).', { chat_ids: { type: 'array', items: { type: 'string', maxLength: 40 }, maxItems: 20, description: 'Chat ids from coord_chats' }, reason: str('One line on why they need it', 300) }, ['chat_ids']),
  tool('coord_stop', 'Coordinator only: stop a chat that is stuck, looping or going the wrong way. Clears its queue.', { chat_id: str('Chat id from coord_chats', 40), reason: str('One line on why (shown in that chat)', 200) }, ['chat_id']),
  tool('coord_compact', 'Coordinator only: compact a long chat into a summary so it stays fast and cheap. auto=true makes it compact itself after every reply (auto=false turns that off). now=false only changes the auto setting.', { chat_id: str('Chat id from coord_chats', 40), auto: optBool('Compact after every reply from now on'), now: optBool('Compact right now (default true)') }, ['chat_id']),
  tool('coord_new', 'Coordinator only: start a new chat with an agent and a first message. It runs in Ask first mode.', { text: str('First message for the new chat', 4000), agent: str('Agent id from coord_chats (default: another ready agent)', 80), model: str('Optional model id', 80), title: str('Optional short title', 60), project: str('Optional project id', 40) }, ['text']),

  // Sub-sessions: any AgentDock chat can split work into helper chats (shown as branches under it).
  tool('session_spawn', 'Start a sub-session: a helper chat that works on part of your job in parallel. Its final report comes back to you as a message. Use for independent pieces (research, a separate file, a check). You can carry on yourself or just steer.', { task: str('What the sub-session should do, with enough detail to work alone', 6000), title: str('Short title shown in the chat tree', 60), agent: str('Agent id from session_list (default: the same agent as you)', 80), model: str('Optional model id', 80), report: optBool('Send its final report back to you (default true)') }, ['task']),
  tool('session_list', 'List your parent chat (if you are a sub-session), your sub-sessions with their state and last reply, and the agents that are ready.'),
  tool('session_message', 'Send a message to your parent chat or one of your sub-sessions. Queues if it is busy.', { session_id: str('Sub-session id (leave out to message your parent)', 40), text: str('The message', 4000) }, ['text']),
  tool('session_stop', 'Stop one of your sub-sessions.', { session_id: str('Sub-session id', 40) }, ['session_id']),

  // Tab discovery & multi-agent coordination
  tool(
    'browser_tabs',
    'List ALL open Chrome tabs with their tab_id, title, url, and multi-agent claim/share status.',
    { filter: str('Optional substring filter on title or URL', 200) }
  ),
  tool(
    'tab_claim',
    'Claim a tab exclusively or mark it as shared so multiple agents can collaborate without colliding.',
    {
      tab_id: str('Tab ID from browser_tabs (e.g. t1)', 64),
      mode: { type: 'string', enum: ['exclusive', 'shared'], description: 'exclusive = only you edit; shared = multiple agents can work together' },
      note: str('Short note describing what you are doing on this tab', 300),
      force: optBool('Take over an exclusive claim held by another agent'),
    },
    ['tab_id']
  ),
  tool(
    'tab_release',
    'Release your claim or leave a shared tab.',
    { tab_id: str('Tab ID from browser_tabs', 64) },
    ['tab_id']
  ),

  // Tab lifecycle & navigation
  tool(
    'browser_new_tab',
    'Open a new Chrome tab at the given URL and optionally claim it.',
    {
      url: str('URL to open (default about:blank)', 2048),
      claim: { type: 'string', enum: ['exclusive', 'shared', 'none'], description: 'Claim mode for the new tab (default: exclusive)' },
      note: str('Optional note for the claim', 300),
    }
  ),
  tool(
    'browser_focus_tab',
    'Bring a Chrome tab to the foreground.',
    { tab_id: str('Tab ID from browser_tabs', 64) },
    ['tab_id']
  ),
  tool(
    'browser_close_tab',
    'Close a Chrome tab.',
    { tab_id: str('Tab ID from browser_tabs', 64) },
    ['tab_id']
  ),
  tool(
    'browser_navigate',
    'Navigate a tab to a URL (or reload / go back / go forward).',
    {
      tab_id: str('Tab ID from browser_tabs', 64),
      url: str('Full URL to navigate to (http/https/etc.)', 2048),
      action: { type: 'string', enum: ['url', 'reload', 'back', 'forward'], description: 'Default: url' },
    },
    ['tab_id']
  ),

  // Page inspection & interaction
  tool(
    'browser_snapshot',
    'Read visible page text and interactive element references (e1, e2, ...) from a tab. Password values are redacted.',
    {
      tab_id: str('Tab ID from browser_tabs', 64),
      max_text: optInt('Max characters of page text to return (default 8000)', 200),
    },
    ['tab_id']
  ),
  tool(
    'browser_click',
    'Click an element by snapshot ref (e.g. e3), CSS selector, or x/y coordinates using real CDP mouse input.',
    {
      tab_id: str('Tab ID from browser_tabs', 64),
      ref: str('Element ref from latest browser_snapshot (e.g. e3)', 32),
      selector: str('CSS selector fallback if not using ref', 500),
      x: { type: 'number', description: 'Viewport X coordinate (if clicking by position)' },
      y: { type: 'number', description: 'Viewport Y coordinate (if clicking by position)' },
      double_click: optBool('Double-click instead of single-click'),
    },
    ['tab_id']
  ),
  tool(
    'browser_type',
    'Type text into an input/textarea by snapshot ref or CSS selector (or currently focused element).',
    {
      tab_id: str('Tab ID from browser_tabs', 64),
      text: str('Text to type', 4000),
      ref: str('Element ref from latest browser_snapshot', 32),
      selector: str('CSS selector fallback', 500),
      clear: optBool('Clear existing value before typing (default true)'),
      press_enter: optBool('Press Enter after typing'),
    },
    ['tab_id', 'text']
  ),
  tool(
    'browser_press_key',
    'Send a keyboard key press (Enter, Tab, Escape, Backspace, ArrowDown, etc.) to a tab.',
    {
      tab_id: str('Tab ID from browser_tabs', 64),
      key: str('Key name, e.g. Enter, Tab, Escape, ArrowDown, a', 32),
    },
    ['tab_id', 'key']
  ),
  tool(
    'browser_scroll',
    'Scroll a tab vertically or horizontally.',
    {
      tab_id: str('Tab ID from browser_tabs', 64),
      delta_y: { type: 'number', description: 'Vertical pixels to scroll (positive = down, negative = up, default 600)' },
      delta_x: { type: 'number', description: 'Horizontal pixels to scroll (default 0)' },
    },
    ['tab_id']
  ),
  tool(
    'browser_screenshot',
    'Capture a screenshot of a tab and return it as an image.',
    {
      tab_id: str('Tab ID from browser_tabs', 64),
      full_page: optBool('Capture full scrollable page instead of viewport'),
    },
    ['tab_id']
  ),
  tool(
    'browser_viewport',
    'See a tab as a different screen: phone, tablet, laptop, desktop, widescreen, or a custom width/height. Use reset to go back to normal. Take a screenshot after to look.',
    {
      tab_id: str('Tab ID from browser_tabs', 64),
      device: str('phone | tablet | laptop | desktop | widescreen | custom | reset', 16),
      width: { type: 'number', description: 'Custom width in CSS pixels (optional)' },
      height: { type: 'number', description: 'Custom height in CSS pixels (optional)' },
    },
    ['tab_id', 'device']
  ),
  tool(
    'browser_eval',
    'Run JavaScript inside a tab and return the JSON-serializable result.',
    {
      tab_id: str('Tab ID from browser_tabs', 64),
      expression: str('JavaScript expression or IIFE to evaluate', 16000),
    },
    ['tab_id', 'expression']
  ),
  tool(
    'browser_upload_file',
    'Put local files (full Windows paths) into a file input on a tab, like choosing them in the file picker. No size limit.',
    {
      tab_id: str('Tab ID from browser_tabs', 64),
      paths: { type: 'array', items: { type: 'string' }, description: 'Full local file paths, e.g. C:\\Builds\\app.apk' },
      ref: str('Element ref from browser_snapshot (optional)', 64),
      selector: str('CSS selector of the file input (default: first input[type=file])', 500),
    },
    ['tab_id', 'paths']
  ),
  tool(
    'browser_console',
    'Read recent console logs and uncaught exceptions captured from a tab.',
    {
      tab_id: str('Tab ID from browser_tabs', 64),
      limit: optInt('Max entries to return (default 50)', 1),
    },
    ['tab_id']
  ),
  tool(
    'browser_network',
    'Read recent network requests and responses captured from a tab.',
    {
      tab_id: str('Tab ID from browser_tabs', 64),
      limit: optInt('Max entries to return (default 50)', 1),
      filter: str('Optional URL substring filter', 200),
    },
    ['tab_id']
  ),
  tool(
    'browser_wait',
    'Wait until text or a CSS selector appears on a tab (up to timeout_ms).',
    {
      tab_id: str('Tab ID from browser_tabs', 64),
      text: str('Visible text substring to wait for', 300),
      selector: str('CSS selector to wait for', 500),
      timeout_ms: optInt('Timeout in ms (default 10000, max 30000)', 200),
    },
    ['tab_id']
  ),

  // Team collaboration & handoff
  tool(
    'team_post',
    'Send a message to another agent (e.g. claude-1, claude-2, codex, antigravity) or "all", optionally linking a tab_id.',
    {
      to: str('Recipient agent ID or "all"', 64),
      message: str('Message text', 6000),
      tab_id: str('Optional tab_id to hand off or reference', 64),
    },
    ['to', 'message']
  ),
  tool(
    'team_inbox',
    'Read messages and task assignments addressed to you or "all".',
    { after: optInt('Only return messages with id > after', 0) }
  ),
  tool(
    'team_task_create',
    'Create a task on the shared board for another agent (or "all"), optionally referencing a tab_id.',
    {
      assignee: str('Agent ID or "all"', 64),
      title: str('Short task title', 160),
      details: str('Details and expected outcome', 8000),
      tab_id: str('Optional tab_id relevant to this task', 64),
    },
    ['assignee', 'title', 'details']
  ),
  tool('team_tasks', 'List all tasks on the shared task board.'),
  tool(
    'team_task_update',
    'Update a task status and record findings/results.',
    {
      id: { type: 'integer', minimum: 1, description: 'Task ID' },
      status: { type: 'string', enum: ['open', 'in_progress', 'done', 'blocked'] },
      result: str('Progress or findings', 8000),
    },
    ['id', 'status']
  ),
];

export function validate(name, args = {}) {
  const t = tools.find((x) => x.name === name);
  if (!t) throw new Error(`Unknown tool: ${name}`);
  if (!args || typeof args !== 'object' || Array.isArray(args)) {
    throw new Error('Invalid tool arguments');
  }
  for (const k of t.inputSchema.required || []) {
    if (args[k] === undefined || args[k] === null) {
      throw new Error(`Missing required argument: ${k}`);
    }
  }
  for (const [k, v] of Object.entries(args)) {
    if (v === undefined) continue;
    const s = t.inputSchema.properties[k];
    if (!s) throw new Error(`Unexpected argument: ${k}`);
    if (s.type === 'string') {
      if (typeof v !== 'string') throw new Error(`Argument ${k} must be a string`);
      if (s.maxLength !== undefined && v.length > s.maxLength) {
        throw new Error(`Argument ${k} exceeds max length ${s.maxLength}`);
      }
      if (s.enum && !s.enum.includes(v)) {
        throw new Error(`Invalid ${k}: expected one of ${s.enum.join(', ')}`);
      }
    } else if (s.type === 'integer') {
      if (!Number.isSafeInteger(v) || (s.minimum !== undefined && v < s.minimum)) {
        throw new Error(`Invalid integer argument: ${k}`);
      }
    } else if (s.type === 'number') {
      if (typeof v !== 'number' || !Number.isFinite(v)) {
        throw new Error(`Invalid number argument: ${k}`);
      }
    } else if (s.type === 'array') {
      if (!Array.isArray(v) || !v.length || v.length > 50 || v.some((x) => typeof x !== 'string' || !x || x.length > 1024)) {
        throw new Error(`Argument ${k} must be a list of short texts`);
      }
    } else if (s.type === 'boolean') {
      if (typeof v !== 'boolean') {
        throw new Error(`Invalid boolean argument: ${k}`);
      }
    }
  }
  return args;
}
