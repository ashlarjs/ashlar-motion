const paths = {
  play: "M5 3.2v9.6c0 .5.6.8 1 .5l7-4.8a.6.6 0 0 0 0-1L6 2.7c-.4-.3-1 0-1 .5Z",
  pause: "M4 3h3v10H4zM9 3h3v10H9z",
  plus: "M8 3.5v9M3.5 8h9",
  minus: "M3.5 8h9",
  undo: "M6.7 2.8 3 6.5l3.7 3.7M3.4 6.5h5.8a3.4 3.4 0 0 1 0 6.8H7",
  redo: "M9.3 2.8 13 6.5l-3.7 3.7M12.6 6.5H6.8a3.4 3.4 0 0 0 0 6.8H9",
};
export function Icon(props: { name: keyof typeof paths }) {
  const solid = () => props.name === "play" || props.name === "pause";
  return (
    <svg
      viewBox="0 0 16 16"
      width="16"
      height="16"
      aria-hidden="true"
      fill={solid() ? "currentColor" : "none"}
      stroke={solid() ? "none" : "currentColor"}
      stroke-width="1.5"
      stroke-linecap="round"
      stroke-linejoin="round"
    >
      <path d={paths[props.name]} />
    </svg>
  );
}
