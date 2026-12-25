# Calendar Reminders

Desktop-only Obsidian plugin for macOS. It reads upcoming events from every calendar in Apple Calendar and displays local system notifications 12 hours, 6 hours, 1 hour, and 15 minutes before each event.

## Setup

1. Restart Obsidian or reload plugins.
2. Open **Settings → Community plugins → Calendar Reminders**.
3. Choose **Enable notifications** and allow notifications in macOS.
4. Run **Check Apple Calendar now** once. Allow Obsidian to access Calendar when macOS asks.

The plugin checks once per minute and looks 14 days ahead. Obsidian must be open for checks to run. macOS Focus settings can still silence notifications. Only event titles, dates, and IDs are read locally; nothing is sent to a server.
