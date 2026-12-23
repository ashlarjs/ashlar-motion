import { createSignal, flush } from "solid-js";
import type { EditorHost, EditorStage, EditorPictures, TimedCaption } from "../src/editor-stage.tsx";
import type { Edits, SceneInfo, TransitionChoice } from "../src/editable.ts";
import type { VideoConfig } from "../src/time.ts";
import { joinCues, type SoundRun } from "../renderer/sounds.mjs";

export type { SoundRun };
type Value = string | number | boolean;

/** Everything the panels share: the open video, its edits, and how they are saved. */
export function createSession() {
  const [config, setConfig] = createSignal<VideoConfig>();
  const [scenes, setScenes] = createSignal<SceneInfo[]>([]);
  const [frame, setFrame] = createSignal(0);
  const [playing, setPlaying] = createSignal(false);
  const [selectedId, setSelectedId] = createSignal<number>();
  const selected = () => Math.max(0, scenes().findIndex((scene) => scene.id === selectedId()));
  const [saving, setSaving] = createSignal<"saved" | "saving" | "failed">("saved");
  const [sounds, setSounds] = createSignal<SoundRun[]>([]);
  const [captions, setCaptions] = createSignal<TimedCaption[]>([]);
  const [steps, setSteps] = createSignal({ undo: 0, redo: 0 });

  let stage: EditorStage | undefined;
  const pictures = new Map<string, EditorPictures>();
  const [loop, setLoop] = createSignal(true);
  const [muted, setMuted] = createSignal(false);
  let pictureTimer: ReturnType<typeof setTimeout> | undefined;
  let edits: Edits = {};
  let position = 0;
  let past: Edits[] = [];
  let future: Edits[] = [];
  let group = { key: "", time: 0 };

  let dirty = false;
  let saveTimer: ReturnType<typeof setTimeout> | undefined;
  let writing: Promise<void> = Promise.resolve();
  let readTimer: ReturnType<typeof setTimeout> | undefined;

  function refresh() {
    setConfig(stage!.config());
    setScenes(stage!.scenes());
    setSteps({ undo: past.length, redo: future.length });
    flush();
    clearTimeout(readTimer);
    readTimer = setTimeout(readTracks, 250);
  }
  async function readTracks() {
    const tracks = await pictures.get("strip")?.tracks();
    if (!tracks) return;
    setSounds(joinCues(tracks.sounds));
    setCaptions(tracks.captions.sort((a, b) => a.from - b.from));
  }

  function save() {
    clearTimeout(saveTimer);
    if (dirty) {
      dirty = false;
      const body = JSON.stringify(edits);
      writing = writing.then(async () => {
        const response = await fetch("edits", { method: "POST", body }).catch(() => undefined);
        if (!response?.ok) dirty = true;
        setSaving(response?.ok ? (dirty ? "saving" : "saved") : "failed");
      });
    }
    return writing;
  }
  function apply(next: Edits) {
    edits = next;
    stage?.apply(edits);
    // The small pictures cost more than the video, so they follow a moment later.
    pictureTimer ??= setTimeout(() => {
      pictureTimer = undefined;
      for (const view of pictures.values()) view.apply(edits);
    }, 90);
    refresh();
    // A shorter video may end before the playhead.
    seek(position);
    dirty = true;
    setSaving("saving");
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, 300);
  }

  /** Change the edits. Quick changes with the same key become one undo step. */
  function change(key: string, update: (draft: Edits) => void) {
    const now = performance.now();
    if (group.key !== key || now - group.time > 800) past.push(edits);
    group = { key, time: now };
    future = [];
    const draft = structuredClone(edits);
    update(draft);
    apply(prune(draft));
  }
  function travel(from: Edits[], to: Edits[]) {
    const next = from.pop();
    if (!next) return;
    to.push(edits);
    group = { key: "", time: 0 };
    apply(next);
  }

  function seek(next: number) {
    const last = (stage?.config().durationInFrames ?? 1) - 1;
    stage?.seek(Math.max(0, Math.min(last, Math.round(next))));
  }

  const host: EditorHost = {
    stage(next) {
      stage = next;
      // After a code change the page starts again; keep what is not on disk yet.
      if (dirty) stage.apply(edits);
      else {
        const loaded = stage.edits();
        if (JSON.stringify(loaded) !== JSON.stringify(edits)) past = future = [];
        edits = structuredClone(loaded);
      }
      const at = position;
      queueMicrotask(() => {
        stage!.setLoop(loop());
        stage!.setVolume(muted() ? 0 : 1);
        refresh();
        seek(at);
      });
      return {
        frame(at) {
          position = at;
          setFrame(at);
        },
        playing: (value) => void setPlaying(value),
      };
    },
    pictures(name, next) {
      pictures.set(name, next);
      if (dirty) next.apply(edits);
      queueMicrotask(() => {
        ready.forEach((listener) => listener(name));
        if (name !== "strip") return;
        clearTimeout(readTimer);
        readTimer = setTimeout(readTracks, 50);
      });
    },
  };
  const ready = new Set<(name: string) => void>();

  return {
    ...{ host, config, scenes, frame, playing, selected, saving, sounds, captions, steps, loop, muted },
    select(index: number) {
      const scene = scenes()[index];
      if (scene) setSelectedId(scene.id);
    },
    seek,
    step(frames: number) {
      stage?.pause();
      seek(position + frames);
    },
    /** Select a scene and show it, past its transition. */
    open(index: number) {
      const scene = scenes()[index];
      if (!scene) return;
      setSelectedId(scene.id);
      stage?.pause();
      seek(scene.start + scene.overlap);
    },
    /** Go to the scene before or after the selected one. */
    jump(by: number) {
      this.open(Math.max(0, Math.min(scenes().length - 1, selected() + by)));
    },
    toggle: () => stage?.toggle(),
    pause: () => stage?.pause(),
    save,
    /** End a gesture, so the next change is an undo step of its own. */
    commit: () => void (group = { key: "", time: 0 }),
    undo: () => travel(past, future),
    redo: () => travel(future, past),
    /** Called with the name of each picture page when it is ready to draw. */
    onPictures(listener: (name: string) => void) {
      ready.add(listener);
      return () => void ready.delete(listener);
    },
    draw: (name: string, list: Parameters<EditorPictures["draw"]>[0]) =>
      pictures.get(name)?.draw(list),
    closePictures: (name: string) => void pictures.delete(name),
    toggleLoop() {
      const next = !loop();
      setLoop(next);
      stage?.setLoop(next);
    },
    toggleMuted() {
      const next = !muted();
      setMuted(next);
      stage?.setVolume(next ? 0 : 1);
    },
    setSetting(scene: SceneInfo, key: string, value: Value, initial: Value) {
      change(`${scene.key}.${key}`, (draft) => {
        const settings = (sceneEdits(draft, scene).settings ??= {});
        if (value === initial) delete settings[key];
        else settings[key] = value;
      });
    },
    setTiming(scene: SceneInfo, key: "durationInFrames" | "overlap", value: number) {
      const initial = key === "overlap" ? scene.initialOverlap : scene.initialDuration;
      change(`${scene.key}:${key}`, (draft) => {
        const edit = sceneEdits(draft, scene);
        if (value === initial) delete edit[key];
        else edit[key] = value;
      });
    },
    setTransition(scene: SceneInfo, choice: TransitionChoice) {
      change(`${scene.key}:transition`, (draft) => {
        const edit = sceneEdits(draft, scene);
        const { type, from } = scene.initialTransition;
        if (choice.type === type && choice.from === from) delete edit.transition;
        else edit.transition = choice;
        if (choice.type === "none") delete edit.overlap;
      });
    },
    /** Back to how the code has it. Its place in the order stays. */
    resetScene(scene: SceneInfo) {
      change("", (draft) => void delete draft.scenes?.[scene.key!]);
      group = { key: "", time: 0 };
    },
    /** Put a scene at another place in the order. */
    move(scene: SceneInfo, to: number) {
      const next = scenes().filter(({ id }) => id !== scene.id);
      next.splice(to, 0, scene);
      if (next.every(({ id }, i) => id === scenes()[i]!.id)) return;
      change("", (draft) => {
        if (next.every(({ id }, i) => id === i)) delete draft.order;
        else draft.order = next.map(({ key }) => key!);
      });
      group = { key: "", time: 0 };
    },
  };
}
export type Session = ReturnType<typeof createSession>;

/** Frames a scene can shrink to, and how long its transition can be. */
export function limits(scenes: readonly SceneInfo[], index: number) {
  const scene = scenes[index]!;
  const before = scenes[index - 1];
  const after = scenes[index + 1];
  return {
    shortest: Math.max(1, scene.overlap + (after?.overlap ?? 0)),
    longestOverlap: Math.max(
      1,
      Math.min(
        scene.durationInFrames - (after?.overlap ?? 0),
        (before?.durationInFrames ?? 0) - (before?.overlap ?? 0),
      ),
    ),
  };
}

/** Leave nothing behind for scenes that match the code again. */
function prune(edits: Edits) {
  const { scenes = {} } = edits;
  for (const [key, edit] of Object.entries(scenes)) {
    if (edit.settings && Object.keys(edit.settings).length === 0) delete edit.settings;
    if (Object.keys(edit).length === 0) delete scenes[key];
  }
  if (Object.keys(scenes).length === 0) delete edits.scenes;
  return edits;
}
const sceneEdits = (edits: Edits, scene: SceneInfo) =>
  ((edits.scenes ??= {})[scene.key!] ??= {});
