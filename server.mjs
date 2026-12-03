import { createServer } from "node:http";
import next from "next";
import { Server } from "socket.io";
import { bindRooms } from "./server/rooms.mjs";

const dev = process.argv.includes("--dev");
process.env.NODE_ENV ??= dev ? "development" : "production";
const port = Number(process.env.PORT ?? 3000);
const hostname = process.env.HOST ?? "127.0.0.1";
const app = next({ dev, hostname, port });
await app.prepare();

const origin = new URL(process.env.TOGETHER_URL ?? `http://localhost:${port}`).origin;
const http = createServer(app.getRequestHandler());
const io = new Server(http, {
  maxHttpBufferSize: 8192,
  allowRequest: (req, allow) => allow(null, req.headers.origin === origin
    || (!req.headers.origin && req.headers.host === new URL(origin).host)),
});
bindRooms(io);
http.listen(port, hostname, () => console.log(`PNK Together · http://localhost:${port}`));
