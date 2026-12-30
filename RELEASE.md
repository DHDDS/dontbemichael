# Don't Be Michael v0.7.6

**An AI office for your small business.** Pick your kind of business, pick your team, and Michael, your office manager, runs the floor while you run the business.

## What's new in 0.7.6

- **Hire Contracts & Compliance.** It explains an agreement before you sign, keeps your terms, privacy and refund policies true to what you do, and warns you before a license, permit or insurance runs out. It is not a lawyer, and says so.
- **A new dictionary rule replaces the old one.** One press approves the new rule and retires the rules it takes the place of, with Undo.
- **More of your computer is closed to the team.** The Desktop and the rest of your home folder are closed to every team member. Attach a file to give it to them. On Windows, commands a team member runs are not held by this yet.
- **Word files show tracked changes and comments.** You and the team see what was added, removed and commented, and by whom.
- **A Claude error is never taken for an answer.** It could be saved as a team member's job description while Claude was busy or your plan had reached its limit.
- **The Mac app needs macOS 13 or later.** An older Mac keeps 0.7.5.

Every feature, release by release: [docs/FEATURES.md](https://github.com/agentvivekkumar/dontbemichael/blob/main/docs/FEATURES.md)

## Download

| Platform | Download |
|---|---|
| Mac (Apple Silicon and Intel) | [`Dont-Be-Michael-0.7.6-mac-universal.dmg`](https://github.com/agentvivekkumar/dontbemichael/releases/latest/download/Dont-Be-Michael-0.7.6-mac-universal.dmg) |

<!-- windows -->
**Windows 11 (x64):** [`Dont-Be-Michael-0.7.6-win-x64-setup.exe`](https://github.com/agentvivekkumar/dontbemichael/releases/download/v0.7.6/Dont-Be-Michael-0.7.6-win-x64-setup.exe). ARM PCs aren't supported. It is signed by Vivek Kumar. While Windows is still getting to know a new signature, it may say **Windows protected your PC**: click **More info**, check the publisher reads Vivek Kumar, then click **Run anyway**.
<!-- /windows -->

<!-- linux -->
**Linux (x64):** for Ubuntu and Debian, [`Dont-Be-Michael-0.7.6-linux-x86_64.deb`](https://github.com/agentvivekkumar/dontbemichael/releases/download/v0.7.6/Dont-Be-Michael-0.7.6-linux-x86_64.deb). For other distributions, [`Dont-Be-Michael-0.7.6-linux-x86_64.AppImage`](https://github.com/agentvivekkumar/dontbemichael/releases/download/v0.7.6/Dont-Be-Michael-0.7.6-linux-x86_64.AppImage). It needs Ubuntu 24.04, Debian 13 or a system as new.
<!-- /linux -->

[Source code (zip)](https://github.com/agentvivekkumar/dontbemichael/archive/refs/tags/v0.7.6.zip) · [Source code (tar.gz)](https://github.com/agentvivekkumar/dontbemichael/archive/refs/tags/v0.7.6.tar.gz)

## Installing on your Mac

1. Open the downloaded `.dmg` and drag **Don't Be Michael** into your Applications folder.
2. Open it from Applications. The first time, macOS asks if you're sure you want to open an app downloaded from the internet. Click **Open**.

You only do this once. The app is signed with an Apple Developer ID and notarized by Apple.

You also need [Claude Code](https://docs.claude.com/en/docs/claude-code) installed and signed in.

When a new version comes out, the app tells you and links to the download. Install it the same way.

**On 0.2.5 or older?** Those versions can't install signed updates on their own: Restart to update keeps coming back. Download the `.dmg` above and install it the same way, once. Updates work as usual after that.

<!-- linux -->
## Installing on Linux

- **Ubuntu or Debian:** open the `.deb` with your software installer, or run `sudo apt install ./Dont-Be-Michael-0.7.6-linux-x86_64.deb` in the folder you downloaded it to.
- **Other distributions:** make the AppImage executable with `chmod +x Dont-Be-Michael-0.7.6-linux-x86_64.AppImage`, then run it. Some systems need FUSE (`libfuse2`) first. On Ubuntu 23.10 and later the AppImage does not start; use the `.deb` there.

When a new version comes out, the app offers it. Installing a `.deb` update asks for your password.
<!-- /linux -->
