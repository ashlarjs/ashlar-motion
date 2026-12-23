import { createMemo, For, onCleanup, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import { captionAt, type Caption } from "./captions.ts";
import { useCurrentFrame, useRoot, useVideoConfig } from "./components.tsx";

/**
 * Shows the caption for the current time, and highlights the spoken word when
 * the captions have word times. Place it in an HTML scene, above the rest.
 */
export function Captions(props: {
  captions: readonly Caption[];
  /** Color of the word being spoken. */
  activeColor?: string;
  class?: string;
  /** Adds to or replaces the default look of the text. */
  style?: JSX.CSSProperties;
}) {
  const frame = useCurrentFrame();
  const { fps, height } = useVideoConfig();
  // A hair past the frame, so rounding never delays a caption that starts exactly on it.
  const time = () => (frame() + 0.001) / fps;
  // Once, because `captions={parseCaptions(...)}` would otherwise parse again on every frame.
  const captions = createMemo(() => props.captions);
  const caption = createMemo(() => captionAt(captions(), time()));
  const root = useRoot();
  const { tracks } = root;
  if (tracks) {
    const read = () => {
      const current = caption();
      return current ? { anchor: root.frame() - frame(), caption: current } : null;
    };
    tracks.captions.add(read);
    onCleanup(() => tracks.captions.delete(read));
    return null;
  }
  return (
    <Show when={caption()}>
      {(current) => (
        <div
          style={{
            position: "absolute",
            inset: "auto 8% 7%",
            display: "flex",
            "justify-content": "center",
          }}
        >
          <div
            class={props.class}
            style={{
              padding: "0.3em 0.6em",
              "border-radius": "0.3em",
              background: "rgb(0 0 0 / 0.72)",
              color: "#fff",
              font: `600 ${Math.round(height * 0.052)}px / 1.3 system-ui, sans-serif`,
              "text-align": "center",
              "text-wrap": "balance",
              "white-space": "pre-line",
              ...props.style,
            }}
          >
            <Show when={current().words} fallback={current().text}>
              {(words) => (
                <For each={words()}>
                  {(word) => (
                    <span
                      style={{
                        color:
                          time() >= word.start && time() < word.end
                            ? (props.activeColor ?? "#ffb36b")
                            : undefined,
                      }}
                    >
                      {word.text}
                    </span>
                  )}
                </For>
              )}
            </Show>
          </div>
        </div>
      )}
    </Show>
  );
}
