/** What macOS needs to keep the watch running: from login on, and again when it dies. */
import { join } from "node:path";

export const SERVICE = "local.flywheel.watch";

const xml = (text: string): string => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const text = (value: string): string => `<string>${xml(value)}</string>`;

/** A launchd file for this machine. launchd knows none of the shell's settings, so the PATH of now is written into it. */
export function launchdFile({ argv, home, path }: { readonly argv: readonly string[]; readonly home: string; readonly path: string }): string {
	const env = { PATH: path, FLYWHEEL_HOME: home };
	return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>Label</key>${text(SERVICE)}
	<key>ProgramArguments</key><array>${argv.map(text).join("")}</array>
	<key>EnvironmentVariables</key><dict>${Object.entries(env).map(([key, value]) => `<key>${key}</key>${text(value)}`).join("")}</dict>
	<key>RunAtLoad</key><true/>
	<key>KeepAlive</key><true/>
	<key>ThrottleInterval</key><integer>30</integer>
	<!-- A pass that is under way may end first. -->
	<key>ExitTimeOut</key><integer>60</integer>
	<!-- Agents live on when the watch ends: the next one finds them. -->
	<key>AbandonProcessGroup</key><true/>
	<!-- The watch keeps its own log, watch.log. -->
	<key>StandardOutPath</key><string>/dev/null</string>
	<key>StandardErrorPath</key>${text(join(home, "service.err"))}
</dict>
</plist>
`;
}
