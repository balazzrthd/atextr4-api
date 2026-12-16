import express from "express";
import multer from "multer";
import cors from "cors";

const app = express();
const upload = multer({ storage: multer.memoryStorage() });
const PORT = process.env.PORT || 3000;
const GEMINI_API_KEY = (process.env.GEMINI_API_KEY || "").trim();
const GEMINI_MODEL = (process.env.GEMINI_MODEL || "gemini-4-hydrogen").trim();

app.use(express.json({ limit: "4mb" }));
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
  next();
}

app.get("/api/status", (req, res) => {
  const hasKey = Boolean(GEMINI_API_KEY);
  return res.json({
    ok: true,
    provider: "gemini",
    configured: hasKey,
    hasKey,
    model: GEMINI_MODEL,
  });
});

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

app.post("/api/generate", async (req, res) => {
  if (!GEMINI_API_KEY) {
    return res.status(500).json({
      error: "Hiányzik a GEMINI_API_KEY környezeti változó a szerveren.",
    });
  }

  const docs = Array.isArray(req.body?.docs) ? req.body.docs : [];
  const count = Math.max(1, Math.min(30, Number(req.body?.count) || 10));
  const level = req.body?.level === "colloquium" ? "colloquium" : "exam";

  if (!docs.length) {
    return res.status(400).json({ error: "Nincs bemeneti dokumentum a generáláshoz." });
  }

  const combinedText = docs
    .map((d, idx) => `--- FORRÁS ${idx + 1}: ${String(d.fileName || "Dokumentum")} ---\n${String(d.text || "").slice(0, 5000)}`)
    .join("\n\n")
    .slice(0, 24000);

  const prompt = [
    `Készíts pontosan ${count} darab magyar nyelvű, állatorvosi ${level === "exam" ? "szigorlati / államvizsga szintű klinikai" : "kollokviumi"} feleletválasztós tesztkérdést kizárólag a megadott tananyagok alapján.`,
    "Minden kérdéshez adj 4 rövid, egyértelmű, egymástól jól elkülönülő választ (options), pontosan 1 helyes választ (correctIndex: 0-3), rövid magyarázatot (explanation) és a forrás dokumentum nevét (source).",
    "Válaszolj KIZÁRÓLAG érvényes JSON objektummal, markdown kódblokk nélkül, az alábbi sémában:",
    '{"questions":[{"question":"...","options":["...","...","...","..."],"correctIndex":0,"explanation":"...","source":"..."}]}',
    "",
    combinedText,
  ].join("\n");

  try {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(GEMINI_MODEL)}:generateContent?key=${encodeURIComponent(GEMINI_API_KEY)}`;
    const geminiRes = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          responseMimeType: "application/json",
          temperature: 0.3,
        },
      }),
    });

    const geminiData = await geminiRes.json().catch(() => ({}));
    if (!geminiRes.ok) {
      return res.status(geminiRes.status).json({
        error: geminiData?.error?.message || `Gemini API hiba (${geminiRes.status})`,
      });
    }

    const rawText =
      geminiData?.candidates?.[0]?.content?.parts
        ?.map((p) => p.text || "")
        .join("")
        .trim() || "";

    const cleanedJson = rawText.replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
    const parsed = JSON.parse(cleanedJson);
    const questions = Array.isArray(parsed.questions) ? parsed.questions.slice(0, count) : [];

    if (!questions.length) {
      return res.status(502).json({ error: "A Gemini nem adott vissza kérdéseket." });
    }

    return res.json({
      ok: true,
      engine: `Gemini Proxy (${GEMINI_MODEL})`,
      questions,
    });
  } catch (err) {
    return res.status(500).json({
      error: err?.message || "Szerveroldali generálási hiba",
    });
  }
});

app.listen(PORT, () => {
  console.log(`API fut a ${PORT} porton`);
});
