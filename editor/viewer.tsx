import { createSignal, onSettled, Show } from "solid-js";
import { Icon } from "./icon.tsx";
import { clock, IconButton } from "./parts.tsx";
import type { Session } from "./session.ts";

/** The video at its real size, scaled to fit, with the playback controls under it. */
export function Viewer(props: { session: Session }) {
  const { session } = props;
  const [room, setRoom] = createSignal({ width: 0, height: 0 });
  const [guides, setGuides] = createSignal(false);
  let area!: HTMLDivElement;
  onSettled(() => {
    const observer = new ResizeObserver(() => {
      const edge = document.fullscreenElement === area ? 0 : 40;
      setRoom({ width: area.clientWidth - edge, height: area.clientHeight - edge });
    });
    observer.observe(area);
    return () => observer.disconnect();
  });
  const config = () => session.config() ?? { width: 1280, height: 720, fps: 30, durationInFrames: 1 };
  const scale = () =>
    Math.max(0, Math.min(room().width / config().width, room().height / config().height));
  return (
    <section class="viewer panel" aria-label="Video">
      <div class="stage" ref={area} onClick={() => session.toggle()}>
        <div
          class="picture"
          style={{ width: `${config().width * scale()}px`, height: `${config().height * scale()}px` }}
        >
          <iframe
            name="stage"
            title="Video"
            src="/"
            tabindex="-1"
            style={{
              width: `${config().width}px`,
              height: `${config().height}px`,
              transform: `scale(${scale()})`,
            }}
          />
          <Show when={guides()}>
            <svg class="guides" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
              <path d="M5 5H95V95H5ZM10 10H90V90H10ZM50 46V54M47 50H53" />
            </svg>
          </Show>
        </div>
      </div>
      <div class="transport">
        <p class="time">
          <b data-frame={session.frame()}>{clock(session.frame(), config().fps)}</b>
          <span data-length>{clock(config().durationInFrames, config().fps)}</span>
        </p>
        <div class="playback">
          <IconButton
            icon="start"
            label="Go to start"
            keys="Home"
            onClick={() => session.step(-Infinity)}
          />
          <IconButton
            icon="previous"
            label="Previous frame"
            keys="←"
            onClick={() => session.step(-1)}
          />
          <button
            type="button"
            class={["play", { playing: session.playing() }]}
            aria-label={session.playing() ? "Pause" : "Play"}
            data-tip={session.playing() ? "Pause" : "Play"}
            data-keys="Space"
            onClick={() => session.toggle()}
          >
            <Icon name="play" size={18} />
            <Icon name="pause" size={18} />
          </button>
          <IconButton icon="next" label="Next frame" keys="→" onClick={() => session.step(1)} />
          <IconButton
            icon="end"
            label="Go to end"
            keys="End"
            onClick={() => session.step(Number.MAX_SAFE_INTEGER)}
          />
        </div>
        <div class="view">
          <span class="fit quiet">{`${Math.round(scale() * 100)}%`}</span>
          <IconButton
            icon="loop"
            label="Loop"
            keys="L"
            pressed={session.loop()}
            onClick={session.toggleLoop}
          />
          <IconButton
            icon={session.muted() ? "muted" : "sound"}
            label={session.muted() ? "Unmute" : "Mute"}
            keys="M"
            onClick={session.toggleMuted}
          />
          <span data-command="guides">
            <IconButton
              icon="guides"
              label="Safe areas"
              keys="G"
              pressed={guides()}
              onClick={() => setGuides(!guides())}
            />
          </span>
          <span data-command="fullscreen">
            <IconButton
              icon="fullscreen"
              label="Full screen"
              keys="F"
              onClick={() =>
                document.fullscreenElement
                  ? document.exitFullscreen()
                  : area.requestFullscreen().catch(() => {})
              }
            />
          </span>
        </div>
      </div>
    </section>
  );
}
