import { Series, defineVideo, startVideo } from "@ashlarjs/motion";
import { scenes } from "./scenes";

startVideo(
  defineVideo({ fps: 30, width: 1920, height: 1080, scenes }, () => <Series scenes={scenes} />),
);
