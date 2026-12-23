import solid from "@solidjs/vite-plugin";
export default {
  base: "./",
  plugins: [solid()],
  resolve: { dedupe: ["solid-js", "@solidjs/web"] },
};
