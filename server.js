import express from "express";
import multer from "multer";
import cors from "cors";

const app = express();
const upload = multer({ storage: multer.memoryStorage() });

app.use(express.json());
app.use(
  cors({
    origin: [
      "https://balazzrthd.github.io",
      "https://www.atextr4.hu",
    ],
  })
);

function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization || "";
  const token = authHeader.replace("Bearer ", "").trim();

  if (!token) {
    return res.status(401).json({ error: "Hiányzó hitelesítés" });
  }
  // Élesben itt ellenőrizd a valódi munkamenetet / jogosultságot
  next();
}

app.post("/api/folders", requireAuth, async (req, res) => {
  const { name, parentPath = "/" } = req.body;
  if (!name) {
    return res.status(400).json({ error: "Hiányzik a mappanév" });
  }

  return res.status(201).json({
    ok: true,
    path: `${parentPath}/${name}`.replace("//", "/"),
  });
});

app.post("/api/upload", requireAuth, upload.single("file"), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: "Nincs feltöltött fájl" });
  }

  return res.status(201).json({
    ok: true,
    fileName: req.file.originalname,
    size: req.file.size,
  });
});

app.listen(3000, () => {
  console.log("API fut a http://localhost:3000 címen");
});