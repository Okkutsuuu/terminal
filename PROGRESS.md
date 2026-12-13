# Progress

Read this first when picking up the work. Last updated 13 December 2026.

## Where things stand

**v0.1 is built** in `app/` on `feat/v0.1-app` (ROADMAP.md, Phases 1–4), and checked by the
automated self-test and unit tests on the development Mac (TESTING.md, A-1 to A-3). Phase 5
(release candidate) is in progress: what is left needs a person, the target Mac or an Apple
Developer account.

| Area | State |
|---|---|
| Repository | `main` from the design commit; Phase 0 in PR Okkutsuuu/terminal#1; v0.1 on `feat/v0.1-app` |
| Terminal | Verified on the dev Mac: login shell, typing, output, resize, find, splits, close confirmation; echo p95 ≤ 5 ms, 9–15 MB/s |
| Workspaces | Verified: Launchpad, opening a workspace, tabs, palette, closing the last workspace, restore across two launches (D-014). Built, not checked automatically: `⌘1`–`⌘9` |
| Presence and Smart Focus | Verified with OSC 7501 from the test's own shell: notice, announcement, media quieted and released. Real agents verified in Phase 0 |
| Stage | Verified: docked, floating, 80-column rule, chip, overlays covering it, isolation from the page's world. YouTube pause, mute, suspension verified signed out. Not verified: signed-in YouTube, Instagram, floating over full-screen apps |
| Settings | Verified: all eight sections open and the dark appearance applies. Built, not checked automatically: shortcut rebinding, privacy actions |
| Brand | The owner's sleeping-cat logo is the app icon and the in-app mark (D-021) |
| Packaging | `scripts/build.sh` builds the app and, with `--dmg`, a disk image. Ad-hoc signed; not notarized |

## Next

1. Owner: review and merge the v0.1 pull request; confirm `main` as GitHub's default branch (D-002).
2. Owner: TESTING.md A-4 on the target M3 / 16 GB, VoiceOver, and the manual Stage checks
   (YouTube signed in, Instagram) with your accounts.
3. Owner: say whether the interface's accent colour should move to the brand blue. Right now the
   logo carries the brand colours and Zero Gravity's tokens are unchanged (D-021).
4. Developer ID signing and notarization once an Apple Developer account exists.
5. Then v0.2 planning (ROADMAP.md).

## Notes for whoever continues

- Run the self-test after any change near layout, the Stage or Smart Focus; it catches what unit
  tests cannot (TESTING.md, A-2). Keep its window visible: covered windows stop drawing (D-020).
- `--test-sites` needs a normal network; a slow one leaves YouTube's player unstarted.
- Agent TUIs write their own config. Okkutsu never edits agent configuration in v0.1 (D-017).
- Results under `app/results/` and `spikes/host/results/` contain personal paths; they are
  git-ignored.
