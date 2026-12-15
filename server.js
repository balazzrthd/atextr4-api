const express = require("express");
const cors = require("cors");
const multer = require("multer");

const app = express();
const PORT = process.env.PORT || 3000;
const API_TOKEN = process.env.API_TOKEN;

const allowedOrigins = [
  "https://balazzrthd.github.io"
];

app.use(
  cors({
    origin(origin, callback) {
      if (!origin || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(new Error("CORS nem engedélyezett"));
    }
  })
);

app.use(express.json());

function requireAuth(req, res, next) {
  if (!API_TOKEN) {
    return res.status(500).json({ error: "Szerveroldali API_TOKEN nincs beállítva" });
  }

  const authHeader = req.headers.authorization || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";

  if (!token || token !== API_TOKEN) {
    return res.status(401).json({ error: "Érvénytelen vagy hiányzó hitelesítés" });
  }

  return next();
}

const upload = multer({ storage: multer.memoryStorage() });

app.post("/api/folders", requireAuth, (req, res) => {
  const { name } = req.body || {};
  if (!name) return res.status(400).json({ error: "Hiányzik a mappanév" });
  return res.status(201).json({ ok: true, path: `/${name}` });
});

app.post("/api/upload", requireAuth, upload.single("file"), (req, res) => {
  if (!req.file) return res.status(400).json({ error: "Hiányzik a fájl" });
  return res.status(201).json({
    ok: true,
    filename: req.file.originalname,
    size: req.file.size
  });
});

app.listen(PORT, () => {
  console.log(`API fut a ${PORT} porton`);
});
