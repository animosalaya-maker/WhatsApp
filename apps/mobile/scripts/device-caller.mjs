// The other side of a call for device-check.py. It rings and follows what happens; it sends no sound.
import { io } from "socket.io-client";

const [api, token, conversationId] = process.argv.slice(2);
const socket = io(`${api.replace(/\/api$/, "")}/messaging`, { auth: { token }, transports: ["websocket"] });
const say = (text) => console.log(text);
socket.on("messaging:ready", async () => {
  const result = await socket.emitWithAck("call:start", { conversationId, video: false });
  say(result.ok ? (result.ringing ? "RINGING" : "WAKING") : `REFUSED ${result.code}`);
  if (!result.ok) process.exit(1);
  socket.on("call:ringing", () => say("RINGING"));
  socket.on("call:accepted", () => say("ACCEPTED"));
  socket.on("call:ended", ({ reason }) => { say(`ENDED ${reason}`); process.exit(0); });
});
setTimeout(() => { say("TIMEOUT"); process.exit(1); }, 90_000);
