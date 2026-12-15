// Loaded on demand so the reading sidebar never boots the notebook application.
import { createRoot } from "react-dom/client";
import { configureClient } from "@/app/client-runtime";
import { CoverDialog } from "@/app/cover-button";

export function openPanelCover({note, runtime, save}) {
  const host = document.createElement("div");
  document.body.append(host);
  configureClient(runtime);
  const root = createRoot(host);
  function close() {
    root.unmount();
    host.remove();
    configureClient({});
  }
  root.render(<CoverDialog note={note} save={save} close={close}/>);
}
