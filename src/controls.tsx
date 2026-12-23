import type { Player } from "./player.ts";

const button = {
  font: "inherit",
  color: "inherit",
  background: "transparent",
  border: "0",
  padding: "6px 10px",
  cursor: "pointer",
};

/**
 * Space plays or pauses, arrows step one frame (ten with Shift), Home and End jump.
 * Attach it to the window for a page that is only a video, or to an element inside an app.
 */
export function playerKeys(player: Player) {
  return (event: KeyboardEvent) => {
    const last = player.timeline.config.durationInFrames - 1;
    const target = event.target as HTMLElement | null;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    // Buttons already answer to Space; text fields need every key.
    const slider = target?.matches?.("[data-motion-scrubber]");
    const button = event.key === " " && target?.closest?.("button");
    if (button || (!slider && target?.closest?.("input, textarea, select, [contenteditable]")))
      return;
    const distance = event.shiftKey ? 10 : 1;
    if (event.key === " ") player.toggle();
    else if (event.key === "ArrowLeft") player.step(-distance);
    else if (event.key === "ArrowRight") player.step(distance);
    else if (event.key === "Home") player.step(-last);
    else if (event.key === "End") player.step(last);
    else return;
    event.preventDefault();
  };
}

/** Play button, scrub bar and frame counter. */
export function PlayerControls(props: { player: Player }) {
  const { player } = props;
  const { frame, config } = player.timeline;
  const last = () => config.durationInFrames - 1;
  return (
    <div
      role="group"
      aria-label="Video controls"
      style={{
        display: "flex",
        "align-items": "center",
        gap: "8px",
        padding: "8px",
        font: "13px system-ui, sans-serif",
        "font-variant-numeric": "tabular-nums",
      }}
    >
      <button type="button" style={{ ...button, width: "64px" }} onClick={player.toggle}>
        {player.playing() ? "Pause" : "Play"}
      </button>
      <input
        data-motion-scrubber
        type="range"
        aria-label="Frame"
        min="0"
        max={last()}
        step="1"
        value={frame()}
        onInput={(event) => {
          player.pause();
          player.seekFrame(event.currentTarget.valueAsNumber);
        }}
        style={{ flex: "1", "min-width": "0" }}
      />
      <output style={{ "min-width": "150px", "text-align": "right" }}>
        {`${frame()} / ${last()} · ${(frame() / config.fps).toFixed(2)}s`}
      </output>
    </div>
  );
}
