# UI map

Index of user-visible UI surfaces to the files that own them. Read this map before UI work, then open the owning file; the source is authoritative for markup and props. When a UI element moves, is added, or is removed, update its entry here.

## Entry, shell, and global styling

| UI concern | File | What lives there |
| --- | --- | --- |
| Page shell, title, favicon | `frontend/index.html` | `#root`, document title, fonts/meta/favicon links |
| Brand asset | `frontend/public/logo.svg` | Flat logo mark served as the app logo/favicon asset |
| Boot and providers | `frontend/src/main.tsx` | React Query, tRPC HTTP/WS client, `PrefsProvider`, mounts `App` |
| App shell and view switching | `frontend/src/App.tsx` | `View` (`focus`/`leaderboard`/`profile`), loading screen, signed-out gate, zen-mode short circuit, `TopNav`, main view, footer, `AppearanceDrawer`, `Toasts`, global `Z` zen shortcut, `?palette=` deep link |
| Focus view composition | `frontend/src/App.tsx` | Desktop grid: `TimerStage` left; `TodayCard` and `SocialAside` stacked right |
| Global CSS and design tokens | `frontend/src/index.css` | Tailwind `@theme` colours/fonts/radius; `--sf-*` surface variables; viewport-height hidden-overflow shell; desktop `112.5%` root scale at `lg+`; `glass`, `glass-soft`, `focus-ring`, `btn-primary`, `btn-ghost`, `chip`, `thin-scroll`, `avatar`, `timer-ring`; `animate-pulse-dot`, `animate-rise`, `animate-float-up`; image-background veil |
| tRPC client | `frontend/src/trpc.ts` | Shared tRPC hooks |
| Auth client | `frontend/src/auth-client.ts` | `useSession`, sign in/up, guest, social provider, email verification helpers |

## Navigation and chrome

**File:** `frontend/src/components/TopNav.tsx`

- Brand button (`Logo` + `Cafey`) returns to Focus.
- Desktop tabs and mobile tab row: **Focus**, **Leaderboard**, **Profile**.
- Streak chip with `FlameIcon`.
- Zen toggle (`ZenIcon`, `aria-pressed`) and Appearance button (`PaletteIcon`).
- Avatar account menu: signed-in name, streak, **My profile**, **Appearance**, **Zen mode / Leave zen mode**, **Sign out**.
- Internal `Tab` button.

**File:** `frontend/src/App.tsx`
- `Toasts`: fixed bottom-right notification stack.
- Footer line: `Cafey · focus together · built for the PLAN.md MVP`.

## Focus view: timer

**Files:** `frontend/src/components/TimerStage.tsx`, `frontend/src/components/TimerRing.tsx`

- `TimerStage`: **Solo / Group** mode tabs; active room chip; switches between `SoloBody`, `GroupBody`, and `RoomLobby`.
- `SoloBody`: phase picker (**Focus / Short break / Long break**); `TimerRing` with clock and phase label; round pips; **Start/Pause**, **Skip**, **Reset**; focus intention field.
- `GroupBody`: live/synced status dot; room `TimerRing`; round pips; **Start focus**, **Short break**, **Restart**, **Next phase**; shared intention field; member presence strip.
- `RoomLobby`: **Join a room** / **Create a room** tabs; room-code form; room-name form with 15/25/45/50 minute focus chips.
- Shared pieces: `ModeTab`, `PhasePicker`, `RoundPips`, `TaskField`, `PresenceStrip`, `RoomChip` (copy code / leave room).
- `TimerRing`: SVG progress ring with phase colour, optional live glow, centered children.

**State/logic:** `frontend/src/hooks/useSoloTimer.ts`, `frontend/src/hooks/useRoom.ts`, `frontend/src/hooks/useNow.ts`

- `useSoloTimer`: solo timer phases, rounds, persistence, pause/resume, skip/reset, progress; completion callback logs a session and notifies.
- `useRoom`: room clock, members, presence, messages, start/skip, chat send and reactions, join/leave.
- `useNow`: ticking wall clock for countdown display.

## Focus view: today card

**File:** `frontend/src/components/TodayCard.tsx`

- Three headline stats: **Today** pomos, **Focused** minutes, **Streak** days.
- **Session checklist**: add intention form, check/remove items, active count, empty state; stored in `localStorage` key `syncfocus.checklist`.
- **Lifetime focus** footer using `formatMinutes`.

## Focus view: social sidebar

**File:** `frontend/src/components/SocialAside.tsx`
- **Friends / Chat** tab switcher; mounts either panel.

**Files:** `frontend/src/components/FriendsPanel.tsx`, `frontend/src/components/ChatPanel.tsx`

- `FriendsPanel`: heading, **+ Add / Close** search toggle, friend rows (avatar, presence dot, current room/status, **Join** button when joinable), empty/loading skeleton.
- `AddFriend`: name/email search, result rows with **Add**, no-results state.
- `ChatPanel`: no-active-room empty state; room heading with live dot; scrollable message list; quick reactions (`👍 🔥 ☕ 💪 🎉`); message composer with send button.
- `MessageRow`: system notices, reaction rows, chat messages with avatar, name, relative time, bubble.

## Leaderboard view

**File:** `frontend/src/components/Leaderboard.tsx`

- Heading and signed-in user's name.
- `Segmented` controls: scope **Friends / Everyone**; range **Week / Month / All time**.
- Ranked list rows: medal or rank number, avatar, name (with **YOU** marker), relative progress bar, total focus time, session count; row click opens profile.
- Loading, empty, and my-row highlight states.

## Profile view

**File:** `frontend/src/components/Profile.tsx`

- Optional **Back** button.
- Identity header: cover strip, avatar with upload control, name, **You** / **Friend** chips, member-since date, **Remove avatar**, **Add friend** action for non-friends.
- **Focus statistics** card: `Week / Month / All time` range tabs; today `Ring`; six `Tile` stats (**Focused**, **Sessions**, **Streak**, **30-day avg**, **Active days**, **Best day**).
- Chart cards: **Daily focus** (`BarChart`), **Weekly trend** (`AreaChart`), **When they focus** (`HourHistogram`), using `ChartCard`.
- Personal-best line and **See them on the leaderboard** button for other profiles.
- Avatar file validation and square-crop helper `squareAvatarDataUrl`.

## Zen mode

**File:** `frontend/src/components/ZenDock.tsx`

- Fixed bottom-right timer dock replacing the full shell when `prefs.zen` is active.
- Phase chip, round counter, optional room chip, mini ring, clock, primary status, **Restart**, **Start/Pause**, **Skip**, close button, and exit hint strip.
- Reuses the same `useSoloTimer` / `useRoom` state as Focus so running blocks continue uninterrupted.

## Authentication

**File:** `frontend/src/components/AuthGate.tsx`

- Brand header (`LogoMark`, **Cafey**, tagline).
- Social provider buttons (**Google**, **GitHub**) when configured, with separator.
- Mode tabs: **Guest / Sign in / Sign up**.
- Forms: guest display name; sign-in email/password; sign-up name/email/password; shared `Field` input.
- Verification-pending panel: **Check your email**, resend link, back to sign in.
- Notice and error banners, including unverified-email recovery.
- Uses `continueAsGuest`, `signIn`, `signUp`, `sendVerificationEmail`, `signInWithProvider` from `frontend/src/auth-client.ts`.

## Appearance drawer

**File:** `frontend/src/components/ThemeStudio.tsx`

- Right-side `AppearanceDrawer`; opens from TopNav, account menu, or `?palette=CODE`; closes by close button, backdrop, or `Escape`.
- Tabs: **Themes**, **Custom**, **Library**, **Wallpaper**.
- **Themes**: preset grid with swatches, active check, theme labels/scheme.
- **Custom**: colour pickers and hex inputs for `CUSTOM_FIELDS` (**Page**, **Panel**, **Text**, **Accent**, **Accent 2**), live preview, **Reset palette**, **Use this theme / Active**, and **Save this palette** (name, 50-palette limit).
- **Library**: **Add by share code** lookup/preview/import, **My palettes** list with `PaletteCard` (apply, copy share link, toggle sharing, delete).
- **Wallpaper**: background preset grid, **From a URL**, **Upload an image** (10 MB max), current URL indicator, **Clear background**.
- Footer **Reset everything to defaults**.
- Shared pieces: `Swatches`, `PaletteCard`, `resolveThemePage`.

**Theme model:** `frontend/src/lib/theme.ts`

- Presets in `THEMES`: `midnight`, `ember`, `ocean`, `forest`, `rose`, `nebula`, `carbon`, `daylight`.
- `DEFAULT_CUSTOM`, `customThemeDef`, `paletteToVars`, `resolveTheme`, `applyTheme`, `THEME_VARS`, `THEME_BY_ID`, colour helpers.
- Themes write CSS variables consumed by `index.css`; there are no UI gradients.

**Background model:** `frontend/src/lib/backgrounds.ts`

- `BACKGROUNDS` currently contains the solid theme preset (`none`).
- `resolveBackground` maps `null`, legacy `preset:*`, `url:*`, and `data:*` values to `--sf-page`; `MAX_UPLOAD_BYTES` enforces the upload limit.

**Preferences state:** `frontend/src/lib/prefs.tsx`

- `PrefsProvider` / `usePrefs` persist `theme`, `customTheme`, `background`, and `zen` through tRPC.
- Applies theme variables and background resolution to the document; exposes `setTheme`, `setCustomTheme`, `previewCustomTheme`, `setBackground`, `setZen`, `toggleZen`, `reset`.

## Shared UI primitives

| Element | File | Contents |
| --- | --- | --- |
| Brand and icon set | `frontend/src/components/icons.tsx` | `LogoMark`, `Logo`; `FlameIcon`, `TrophyIcon`, `ChatIcon`, `MedalIcon`, `ChartIcon`, `UserIcon`, `PaletteIcon`, `ImageIcon`, `PlusIcon`, `GridIcon`, `SlidersIcon`, `ZenIcon`, `ShareIcon`, `DownloadIcon`, `BookmarkIcon`, `TrashIcon`, `CopyIcon`, `CloseIcon`, `ResetIcon`, `CheckIcon`, `PlayIcon`, `PauseIcon`, `SkipIcon`, `ArrowLeftIcon`, `EyeOffIcon`, `MoveIcon`, `CrownIcon`, `FriendshipIcon` |
| Avatars | `frontend/src/components/Avatar.tsx` | Uploaded image with fallback initials tile; deterministic colour; `--avatar-size` variable |
| Charts | `frontend/src/components/charts.tsx` | `BarChart`, `AreaChart`, `HourHistogram`, `Ring`, `ChartCard`, empty state; flat `TONE` colours |
| Formatting and timer labels | `frontend/src/lib/format.ts` | `formatClock`, `formatMinutes`, `PHASE_LABEL`, `PHASE_TONE`, `initials`, `avatarColor`, `relativeTime` |

## Find it fast

| To change… | Start here |
| --- | --- |
| Brand name / logo / page title | `frontend/index.html`, `frontend/public/logo.svg`, `frontend/src/components/icons.tsx`, `TopNav.tsx`, `AuthGate.tsx` |
| Colour palette, tokens, glass/button primitives | `frontend/src/index.css`, `frontend/src/lib/theme.ts` |
| Theme presets or custom palette fields | `frontend/src/lib/theme.ts`, `frontend/src/components/ThemeStudio.tsx` |
| Wallpaper presets, URL, upload | `frontend/src/lib/backgrounds.ts`, `frontend/src/components/ThemeStudio.tsx` |
| Timer layout and controls | `frontend/src/components/TimerStage.tsx`, `TimerRing.tsx`, `frontend/src/hooks/useSoloTimer.ts` |
| Room lobby / group timer / presence | `frontend/src/components/TimerStage.tsx`, `frontend/src/hooks/useRoom.ts` |
| Checklist and today's stats | `frontend/src/components/TodayCard.tsx` |
| Friends and chat | `frontend/src/components/SocialAside.tsx`, `FriendsPanel.tsx`, `ChatPanel.tsx` |
| Leaderboard rows and filters | `frontend/src/components/Leaderboard.tsx` |
| Profile header, avatar, stats, charts | `frontend/src/components/Profile.tsx`, `frontend/src/components/charts.tsx` |
| Zen mode | `frontend/src/components/ZenDock.tsx`, `frontend/src/App.tsx` (`prefs.zen` short circuit) |
| Sign-in / sign-up / guest / verification | `frontend/src/components/AuthGate.tsx`, `frontend/src/auth-client.ts` |
| Desktop scaling and layout widths | `frontend/src/index.css`, `frontend/src/App.tsx`, `TopNav.tsx`, `Leaderboard.tsx`, `Profile.tsx` |
