/**
 * What's New, newest version first. TO ANNOUNCE A FEATURE, ADD AN ITEM to the version it ships in.
 * `topic` links to a help topic (help/topics.ts); `show` adds a button that runs a command.
 */
export interface NewsItem { title: string; text: string; topic?: string; show?: { label: string; command: string; arg?: unknown } }
export interface NewsVersion { version: string; items: NewsItem[] }

export const WHATS_NEW: NewsVersion[] = [
  { version: '0.3.0', items: [
    { title: 'Search for anything', text: 'Type what you want to do in the title bar’s Search and press Enter. It finds commands, styles and text, and can pass your question to Claude.', topic: 'search', show: { label: 'Try It', command: 'app.search' } },
    { title: 'KeyTips', text: 'On Windows, press Alt and type the letters, as in Word.', topic: 'keytips' },
    { title: 'Your own shortcuts and toolbar', text: 'Change any keyboard shortcut, and right-click a ribbon button to put it in the title bar.', topic: 'shortcuts', show: { label: 'Customize', command: 'app.customizeKeyboard' } },
    { title: 'Outline, Focus Mode and Multiple Pages', text: 'Rearrange a document by its headings, write without distractions, or look over whole pages at once.', topic: 'views' },
    { title: 'A better Navigation pane', text: 'Drag headings to move whole sections, flip through page pictures, and see search results with the words around them.', topic: 'navigation', show: { label: 'Open It', command: 'nav.showHeadings' } },
    { title: 'More powerful Find and Replace', text: 'Search by formatting or style, use special characters and Word’s wildcards, and look in headers and notes.', topic: 'find' },
    { title: 'Pick up where you left off', text: 'Documents open with your zoom and offer to jump to your last edit. The start screen keeps pinned and recent files at hand.', topic: 'start' },
    { title: 'Repeat and Word’s editing keys', text: 'F4 repeats your last action, F8 extends the selection, Shift+F5 returns to your last edit, and many more Word shortcuts work.', topic: 'repeat' },
    { title: 'Two documents side by side', text: 'Compare two open documents while they scroll together.', topic: 'windows' }
  ] }
]
