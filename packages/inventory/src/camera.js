let loadDecoder;
export function setDecoder(loader) {
  loadDecoder = loader;
}

export async function openCamera(container, dialog, onCode) {
  const status = document.createElement("p"),
    video = document.createElement("video"),
    cancel = document.createElement("button");
  status.setAttribute("role", "status");
  status.textContent = "Starting camera…";
  video.playsInline = true;
  video.muted = true;
  cancel.type = "button";
  cancel.textContent = "Close camera";
  container.replaceChildren(status, video, cancel);
  let stream,
    timer,
    stopped = false;
  const observer = new MutationObserver(() => {
    if (!container.isConnected) stop();
  });
  function stop() {
    stopped = true;
    clearTimeout(timer);
    stream?.getTracks().forEach((track) => track.stop());
    video.srcObject = null;
    observer.disconnect();
    dialog.removeEventListener("close", stop);
    container.replaceChildren();
  }
  cancel.onclick = stop;
  dialog.addEventListener("close", stop, { once: true });
  observer.observe(dialog, { subtree: true, childList: true });
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw Error("unavailable");
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: "environment" } },
      audio: false,
    });
    if (stopped) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    video.srcObject = stream;
    await video.play();
    const { readCameraFrame } = await loadDecoder();
    status.textContent = "Point the camera at the product barcode.";
    const canvas = document.createElement("canvas");
    async function scan() {
      if (stopped) return;
      if (video.videoWidth) {
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        const context = canvas.getContext("2d", { willReadFrequently: true });
        context.drawImage(video, 0, 0);
        const code = await readCameraFrame(canvas);
        if (code && !stopped) {
          stop();
          onCode(code);
          return;
        }
      }
      if (!stopped) timer = setTimeout(() => scan().catch(fail), 350);
    }
    void scan().catch(fail);
  } catch {
    fail();
  }
  function fail() {
    if (stopped) return;
    stream?.getTracks().forEach((t) => t.stop());
    video.remove();
    status.textContent =
      "Camera unavailable. Search by material name or type the barcode.";
  }
}
