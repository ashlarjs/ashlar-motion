import { createSignal, For, Match, Show, Switch } from "solid-js";
import { clock, Pictures, Segments } from "./parts.tsx";
import type { Session } from "./session.ts";

const formats = [
  { id: "mp4", name: "MP4", use: "Plays everywhere. The right choice for sharing." },
  { id: "webm", name: "WebM", use: "Smaller files for web pages." },
  { id: "mov", name: "ProRes", use: "Large files for further editing." },
  { id: "gif", name: "GIF", use: "Short loops without sound." },
];
type State =
  | { at: "ready"; error?: string }
  | { at: "working"; done: number; total: number }
  | { at: "done"; file: string; ms: number };

export function ExportDialog(props: {
  session: Session;
  /** Receives the function that opens the dialog. */
  ref: (open: () => void) => void;
}) {
  const [format, setFormat] = createSignal("mp4");
  const [scale, setScale] = createSignal(1);
  const [state, setState] = createSignal<State>({ at: "ready" });
  const [open, setOpen] = createSignal(false);
  let dialog!: HTMLDialogElement;
  let stop: AbortController | undefined;
  const config = () =>
    props.session.config() ?? { width: 16, height: 9, fps: 30, durationInFrames: 1 };
  const size = (scale: number) => `${config().width * scale} × ${config().height * scale}`;
  /** The video's shape within the space beside the choices. */
  const shape = () => {
    const by = Math.min(400 / config().width, 400 / config().height);
    return { width: `${config().width * by}px`, height: `${config().height * by}px` };
  };
  /** The frame that is being drawn, or the one on screen. */
  const picture = () => {
    const { width, height } = shape();
    const frame = working()?.done || props.session.frame();
    return [{ id: "0", frame, x: 0, y: 0, width: parseFloat(width), height: parseFloat(height) }];
  };
  const working = () => {
    const now = state();
    return now.at === "working" ? now : undefined;
  };
  const finished = () => {
    const now = state();
    return now.at === "done" ? now : undefined;
  };
  const problem = () => {
    const now = state();
    return now.at === "ready" ? now.error : undefined;
  };

  async function start() {
    props.session.pause();
    stop = new AbortController();
    const body = JSON.stringify({ format: format(), scale: scale() });
    setState({ at: "working", done: 0, total: 0 });
    try {
      await props.session.save();
      const response = await fetch("export", { method: "POST", body, signal: stop.signal });
      if (!response.ok) throw new Error((await response.json()).error);
      let text = "";
      const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        const lines = (text + value).split("\n");
        text = lines.pop()!;
        const line = lines.at(-1) && JSON.parse(lines.at(-1)!);
        if (line?.error) throw new Error(line.error);
        if (line) setState(line.file ? { at: "done", ...line } : { at: "working", ...line });
      }
    } catch (error) {
      setState({
        at: "ready",
        error: stop.signal.aborted ? undefined : (error as Error).message,
      });
    }
  }

  return (
    <dialog
      ref={(element) => {
        dialog = element;
        props.ref(() => (setOpen(true), element.showModal()));
      }}
      aria-label="Export"
      onClose={() => {
        stop?.abort();
        setOpen(false);
        setState({ at: "ready" });
      }}
    >
      <div class="screen">
        <Show when={open()}>
          <Show
            when={finished()?.file}
            fallback={
              <Pictures session={props.session} name="export" list={picture} style={shape()} />
            }
          >
            {(file) => (
              <Switch
                fallback={
                  <Pictures session={props.session} name="export" list={picture} style={shape()} />
                }
              >
                <Match when={/\.(mp4|webm)$/.test(file())}>
                  <video src={`renders/${file()}`} style={shape()} controls muted autoplay loop />
                </Match>
                <Match when={file().endsWith(".gif")}>
                  <img src={`renders/${file()}`} style={shape()} alt="The exported video" />
                </Match>
              </Switch>
            )}
          </Show>
        </Show>
      </div>
      <div class="details">
        <Switch>
          <Match when={state().at === "ready"}>
            <h2>Export</h2>
            <fieldset class="formats">
              <legend>Format</legend>
              <For each={formats}>
                {(option) => (
                  <label>
                    <input
                      type="radio"
                      name="format"
                      checked={format() === option.id}
                      onChange={() => setFormat(option.id)}
                    />
                    <b>{option.name}</b>
                    <span>{option.use}</span>
                  </label>
                )}
              </For>
            </fieldset>
            <div class="size">
              <span class="label">Size</span>
              <Segments
                label="Size"
                value={scale()}
                options={[
                  { value: 0.5, label: "Half" },
                  { value: 1, label: "Full" },
                  { value: 2, label: "Double" },
                ]}
                onChange={setScale}
              />
            </div>
            <dl class="facts">
              <div>
                <dt>Picture</dt>
                <dd>{size(scale())}</dd>
              </div>
              <div>
                <dt>Length</dt>
                <dd>{clock(config().durationInFrames, config().fps)}</dd>
              </div>
              <div>
                <dt>Frames</dt>
                <dd>{`${config().durationInFrames} at ${config().fps} per second`}</dd>
              </div>
            </dl>
            <p class="problem" role="alert">
              {problem()}
            </p>
            <div class="actions">
              <button type="button" class="plain" onClick={() => dialog.close()}>
                Cancel
              </button>
              <button type="button" class="primary" onClick={start}>
                Export video
              </button>
            </div>
          </Match>
          <Match when={working()}>
            {(now) => (
              <>
                <h2>Exporting</h2>
                <p class="percent">
                  {now().total ? `${Math.floor((now().done / now().total) * 100)}%` : "0%"}
                </p>
                <progress
                  aria-label="Export"
                  max={now().total || 1}
                  value={now().total ? now().done : undefined}
                />
                <p class="quiet">
                  {now().total ? `Frame ${now().done} of ${now().total}` : "Building the video"}
                </p>
                <div class="actions">
                  <button type="button" class="plain" onClick={() => stop?.abort()}>
                    Cancel
                  </button>
                </div>
              </>
            )}
          </Match>
          <Match when={finished()}>
            {(result) => (
              <>
                <h2>Your video is ready</h2>
                <p class="quiet">
                  Saved in the video's folder as <b>{`renders/${result().file}`}</b>
                </p>
                <dl class="facts">
                  <div>
                    <dt>Picture</dt>
                    <dd>{size(scale())}</dd>
                  </div>
                  <div>
                    <dt>Export time</dt>
                    <dd>{`${(result().ms / 1000).toFixed(1)} s`}</dd>
                  </div>
                </dl>
                <div class="actions">
                  <button type="button" class="plain" onClick={() => dialog.close()}>
                    Close
                  </button>
                  <a class="primary" href={`renders/${result().file}`} target="_blank">
                    Open video
                  </a>
                </div>
              </>
            )}
          </Match>
        </Switch>
      </div>
    </dialog>
  );
}
