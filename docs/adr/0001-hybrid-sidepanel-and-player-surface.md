# Hybrid Side Panel Management Hub and In-Player Viewing Surface

We keep the Chrome Side Panel as the **Management Hub** (model profiles, **Allowed Sites**, **Subtitle Job** progress, cue list editing, and SRT/VTT/ASS import/export) and add a lightweight in-page viewing surface (**Player Control Anchor**, `Alt+T` **Quick Control Panel**, 6 **Subtitle Presets**, **Cinema Dimmer**, and **PiP Stage**) instead of replacing the Side Panel with a Popup and full-tab Options Studio.

## Considered Options

- **Popup + Options Studio (TransVideo pattern)**: Fast glanceable popup and wide settings studio with 16:9 preview, but loses persistent side-by-side cue navigation/editing while watching and would require rewriting the existing Side Panel UI and its test coverage.
- **Side Panel only (status quo)**: Lowest maintenance cost, but forces users to open the Side Panel just to toggle Vietsub, change subtitle style, or pop out PiP while watching in full screen.

## Consequences

- Viewing preferences (**Subtitle Preset**, font size, opacity, bilingual mode, lock-center, **Cinema Dimmer**) live in shared browser storage so changes from either the **Quick Control Panel** or **Management Hub** stay synchronized immediately across the overlay and **PiP Stage**.
- All existing Side Panel editing, export, cache, and test seams remain intact.
