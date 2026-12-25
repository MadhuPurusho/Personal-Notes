const { Plugin, PluginSettingTab, Setting, Notice } = require("obsidian");
const { execFile } = require("child_process");

const DEFAULT_SETTINGS = {
	reminderMinutes: [720, 360, 60, 15],
	lookaheadDays: 14,
	lastNotified: {},
};

const APPLESCRIPT = String.raw`
set outputRows to {}
set currentTime to current date
set endTime to currentTime + (LOOKAHEAD_DAYS * days)
repeat with calendarItem in calendars
	try
		set matchingEvents to (every event of calendarItem whose start date is greater than currentTime and start date is less than endTime)
		repeat with calendarEvent in matchingEvents
			set eventTitle to summary of calendarEvent as text
			set eventUID to uid of calendarEvent as text
			set eventStart to start date of calendarEvent
			set startStamp to eventStart as «class isot»
			set AppleScript's text item delimiters to {tab, return, linefeed}
			set eventTitle to text items of eventTitle as text
			set AppleScript's text item delimiters to ""
			set end of outputRows to eventUID & tab & startStamp & tab & eventTitle
		end repeat
	end try
end repeat
set AppleScript's text item delimiters to linefeed
return outputRows as text
`;

class CalendarRemindersPlugin extends Plugin {
	async onload() {
		this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
		this.settings.lastNotified = this.settings.lastNotified || {};
		this.addSettingTab(new CalendarRemindersSettingTab(this.app, this));
		this.statusBar = this.addStatusBarItem();
		this.statusBar.setText("Calendar reminders: starting…");
		this.addCommand({
			id: "check-calendar-now",
			name: "Check Apple Calendar now",
			callback: () => this.checkCalendar(true),
		});
		this.registerInterval(window.setInterval(() => this.checkCalendar(false), 60_000));
		this.registerTimeout(() => this.checkCalendar(false), 2_000);
	}

	onunload() {
		this.statusBar?.remove();
	}

	async saveSettings() {
		await this.saveData(this.settings);
	}

	async requestNotificationPermission() {
		if (!("Notification" in window)) {
			new Notice("System notifications are not available in this Obsidian environment.");
			return;
		}
		const permission = await window.Notification.requestPermission();
		new Notice(permission === "granted"
			? "Calendar reminder notifications are enabled."
			: "Notifications were not enabled. Check macOS notification settings for Obsidian.");
	}

	async checkCalendar(showResult) {
		if (this.checking) return;
		this.checking = true;
		try {
			const events = await this.fetchEvents();
			const now = Date.now();
			let sent = 0;
			for (const event of events) {
				const start = Date.parse(event.start);
				if (!Number.isFinite(start)) continue;
				for (const minutes of this.settings.reminderMinutes) {
					const fireAt = start - minutes * 60_000;
					const key = `${event.uid}|${event.start}|${minutes}`;
					if (now >= fireAt && now < fireAt + 60_000 && !this.settings.lastNotified[key]) {
						if (this.notify(event.title, minutes, start)) {
							this.settings.lastNotified[key] = now;
							sent++;
						}
					}
				}
			}
			const keepAfter = now - 24 * 60 * 60_000;
			for (const [key, timestamp] of Object.entries(this.settings.lastNotified)) {
				if (timestamp < keepAfter) delete this.settings.lastNotified[key];
			}
			await this.saveSettings();
			this.statusBar?.setText(`Calendar reminders: checked ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`);
			if (showResult) new Notice(`Calendar checked: ${events.length} upcoming event${events.length === 1 ? "" : "s"}${sent ? `; sent ${sent} reminder${sent === 1 ? "" : "s"}` : ""}.`);
		} catch (error) {
			this.statusBar?.setText("Calendar reminders: access needed");
			if (showResult) new Notice(`Could not read Apple Calendar: ${error.message}`);
			console.error("Calendar Reminders: unable to read Apple Calendar", error);
		} finally {
			this.checking = false;
		}
	}

	fetchEvents() {
		return new Promise((resolve, reject) => {
			const script = APPLESCRIPT.replace("LOOKAHEAD_DAYS", String(this.settings.lookaheadDays));
			execFile("/usr/bin/osascript", ["-e", script], { timeout: 30_000, maxBuffer: 8 * 1024 * 1024 }, (error, stdout) => {
				if (error) return reject(new Error(error.message.includes("-1743")
					? "Allow Obsidian to access Calendar in macOS Privacy & Security settings, then try again."
					: error.message));
				const events = stdout.trim().split(/\r?\n/).filter(Boolean).map((row) => {
					const [uid, start, ...title] = row.split("\t");
					return { uid, start, title: title.join("\t") || "Untitled event" };
				});
				resolve(events);
			});
		});
	}

	notify(title, minutes, start) {
		if (!("Notification" in window) || window.Notification.permission !== "granted") return false;
		const when = new Date(start).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
		const distance = minutes === 60 ? "in 1 hour" : minutes === 15 ? "in 15 minutes" : `in ${minutes / 60} hours`;
		try {
			new window.Notification(`Coming up ${distance}: ${title}`, {
				body: `Apple Calendar event starts at ${when}.`,
				tag: `calendar-reminder-${title}-${start}-${minutes}`,
			});
			return true;
		} catch (error) {
			console.error("Calendar Reminders: notification failed", error);
			return false;
		}
	}
}

class CalendarRemindersSettingTab extends PluginSettingTab {
	constructor(app, plugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	display() {
		const { containerEl } = this;
		containerEl.empty();
		containerEl.createEl("h2", { text: "Calendar Reminders" });
		containerEl.createEl("p", { text: "Reminders come from all Apple Calendar calendars on this Mac. Obsidian must be running for checks and notifications." });
		new Setting(containerEl)
			.setName("Enable system notifications")
			.setDesc("Ask macOS for permission to show event reminders.")
			.addButton((button) => button.setButtonText("Enable notifications").setCta().onClick(() => this.plugin.requestNotificationPermission()));
		new Setting(containerEl)
			.setName("Reminder times")
			.setDesc("12 hours, 6 hours, 1 hour, and 15 minutes before each event.")
			.addButton((button) => button.setButtonText("Check calendar now").onClick(() => this.plugin.checkCalendar(true)));
		new Setting(containerEl)
			.setName("Calendar access")
			.setDesc("The first calendar check may prompt macOS to allow Obsidian to access Apple Calendar.");
	}
}

module.exports = CalendarRemindersPlugin;
