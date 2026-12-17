// Copyright 2026 Google LLC
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     https://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

// The Material Symbols Rounded (Apache-2.0) icons this app self-hosts from Google Fonts
// (index.html, between the MATERIAL-SYMBOLS-SUBSET sentinels). Regenerate the subset and <link>
// with `npm run generate:material-symbols` after editing this list.
//
// Why a short list matters: Google Fonts drops `icon_names` and serves the whole variable font
// (over 5 MB) once the request URL passes roughly 4.2 KB. Keep this list to icons the app and its
// extensions use so the self-hosted subset stays compact and the URL stays under the cap.
//
// Icons render nothing until the icon font is ready (the acc-icons-ready gate in index.html), so a
// slow network shows blank slots, never names. A name missing here draws as a word even after load,
// so <Icon> warns in dev when it renders a name this list lacks.

/** Every Material Symbols Rounded ligature the self-hosted subset carries, sorted. */
export const MATERIAL_SYMBOLS_SUBSET: readonly string[] = [
  'account_balance', 'account_balance_wallet', 'account_tree', 'add', 'add_2', 'add_chart',
  'add_comment', 'admin_panel_settings', 'all_inclusive', 'alt_route', 'analytics', 'anchor',
  'animation', 'api', 'approval', 'architecture', 'archive', 'arrow_back', 'arrow_downward',
  'arrow_drop_down', 'arrow_forward', 'arrow_selector_tool', 'arrow_split', 'arrow_upward',
  'article', 'assessment', 'assistant', 'asterisk', 'attach_file', 'attach_money', 'attachment',
  'auto_awesome', 'auto_fix', 'automation', 'autoplay', 'autorenew', 'backpack', 'badge', 'balance',
  'bar_chart', 'block', 'bolt', 'bookmark', 'box', 'broken_image', 'bubble', 'bug_report', 'build',
  'business', 'cable', 'calendar_today', 'calendar_view_week', 'call_merge', 'call_split',
  'campaign', 'cancel', 'captive_portal', 'cards', 'cases', 'category', 'celebration', 'chat',
  'chat_add_on', 'chat_bubble', 'chat_bubble_outline', 'check', 'check_circle', 'check_small',
  'checklist', 'checklist_rtl', 'chevron_left', 'chevron_right', 'chips', 'circle', 'close',
  'close_fullscreen', 'cloud', 'cloud_done', 'cloud_off', 'code', 'code_blocks', 'collapse_content',
  'comment', 'compare', 'compare_arrows', 'conditions', 'construction', 'content_copy', 'create',
  'credit_card_off', 'crisis_alert', 'csv', 'dashboard', 'data_array', 'data_object', 'data_usage',
  'database', 'dataset', 'date_range', 'deck', 'delete', 'density_medium', 'deployed_code',
  'description', 'desk', 'desktop_windows', 'details', 'devices', 'dialogs', 'difference',
  'directions_run', 'dns', 'domain', 'done', 'done_all', 'download', 'download_done', 'draft',
  'drafts', 'drag_handle', 'drag_indicator', 'dropdown', 'eco', 'edit', 'edit_calendar',
  'edit_document', 'edit_note', 'edit_square', 'elevation', 'email', 'emoji_nature', 'error',
  'event_busy', 'expand', 'expand_content', 'expand_less', 'expand_more', 'extension', 'face',
  'fact_check', 'favorite', 'feed', 'file_upload', 'filter', 'filter_alt', 'filter_list', 'finance',
  'fit_screen', 'folder', 'folder_delete', 'forest', 'format_align_left', 'format_list_bulleted', 'forum', 'forward',
  'foundation', 'front_hand', 'gavel', 'gpp_maybe', 'gradient', 'graphic_eq', 'grid_on',
  'grid_view', 'group', 'groups', 'hard_drive', 'height', 'help', 'hide', 'highlight', 'history',
  'home', 'hourglass_empty', 'how_to_reg', 'html', 'http', 'hub', 'info', 'input', 'insights',
  'inventory', 'inventory_2', 'javascript', 'keep', 'key', 'keyboard_arrow_down',
  'keyboard_arrow_up', 'lan', 'laptop', 'layers', 'leaderboard', 'left_panel_close',
  'left_panel_open', 'light', 'lightbulb', 'link', 'link_off', 'list', 'list_alt', 'list_arrow',
  'lists', 'local_activity', 'location_on', 'lock', 'lock_person', 'login', 'logout', 'loop',
  'mail', 'mark_email_read', 'mark_email_unread', 'markdown', 'memory', 'menu', 'merge', 'message',
  'mic', 'mic_off', 'mobile', 'mode', 'monitor', 'monitoring', 'mood', 'more', 'more_vert',
  'new_releases', 'note_add', 'notifications', 'numbers', 'opacity', 'open_in_full', 'open_in_new',
  'output', 'output_circle', 'overview', 'padding', 'paid', 'palette', 'pause', 'pause_circle',
  'payment', 'payments', 'pending', 'people', 'percent', 'person', 'person_check', 'person_outline',
  'person_raised_hand', 'person_search', 'phone', 'picture_as_pdf', 'pill', 'pin', 'play_arrow',
  'playground', 'playlist_add', 'policy', 'portrait', 'power', 'present_to_all', 'print',
  'priority', 'priority_high', 'progress_activity', 'prompt_suggestion', 'public',
  'published_with_changes', 'push_pin', 'question_mark', 'radio', 'radio_button_unchecked',
  'rate_review', 'receipt_long', 'redo', 'refresh', 'remove', 'replay', 'reply', 'request_quote',
  'reset_settings', 'resize', 'restart_alt', 'restore', 'reviews', 'robot_2', 'rocket',
  'rocket_launch', 'room', 'route', 'router', 'routine', 'rss_feed', 'rule', 'save', 'savings',
  'scale', 'schedule', 'schema', 'science', 'script', 'search', 'search_insights', 'security',
  'select', 'send', 'sentiment_calm', 'settings', 'settings_ethernet', 'shapes', 'share', 'shield',
  'shield_lock', 'side_navigation', 'signature', 'slideshow', 'smart_toy', 'snowflake', 'source',
  'space_dashboard', 'speed', 'sprint', 'square', 'stack', 'stars', 'start', 'step', 'steps',
  'stop', 'stop_circle', 'storage', 'store', 'style', 'subdirectory_arrow_right', 'subject',
  'summarize', 'support', 'support_agent', 'swap_horiz', 'switch', 'sync_alt', 'tab', 'table',
  'table_chart', 'table_view', 'tabs', 'tag', 'target', 'task', 'task_alt', 'terminal',
  'text_fields', 'thumb_down', 'thumb_up', 'timeline', 'timer', 'timer_off', 'title', 'token', 'toolbar',
  'tooltip', 'touch_app', 'traffic', 'transform', 'travel', 'travel_explore', 'trending_up', 'try',
  'tune', 'undo', 'unfold_more', 'unpin', 'update', 'upgrade', 'upload', 'upload_file', 'uppercase',
  'variables', 'verified', 'verified_user', 'video_call', 'videocam', 'videocam_off', 'view_quilt',
  'view_timeline', 'visibility', 'visibility_off', 'volume_up', 'warning', 'waves', 'web', 'webhook', 'weight',
  'widgets', 'width', 'window', 'work', 'workflow', 'wrap_text',
];

/** Longest Google Fonts request that still returns a subset (measured 4.2K; kept under with room). */
export const MATERIAL_SYMBOLS_MAX_URL_LENGTH = 4000;

const SUBSET = new Set(MATERIAL_SYMBOLS_SUBSET);

/** True if the Material Symbols Rounded subset carries `name`. */
export const hasMaterialSymbol = (name: string): boolean => SUBSET.has(name);
