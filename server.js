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
  const count = Math.max(1, Math.min(50, Number(req.body?.count) || 10));
  const level = req.body?.level === "colloquium" ? "colloquium" : "exam";

  if (!docs.length) {
    return res.status(400).json({ error: "Nincs bemeneti dokumentum a generáláshoz." });
  }

  const extractQuestionsFromParsed = (parsed) => {
    if (Array.isArray(parsed)) return parsed;
    if (Array.isArray(parsed?.questions)) return parsed.questions;
    if (Array.isArray(parsed?.items)) return parsed.items;
    if (Array.isArray(parsed?.data)) return parsed.data;
    return [];
  };

  const runGeminiBatch = async (charBudget) => {
    const perDocLimit = Math.max(500, Math.min(5000, Math.floor(charBudget / docs.length)));
    const combinedText = docs
      .slice(0, 60)
      .map((d, idx) => {
        const cleanText = String(d.text || "")
          .replace(/[^\p{L}\p{N}\s.,;:!?()°/%+-–—]/gu, " ")
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, perDocLimit);
        return `--- FORRÁS ${idx + 1}: ${String(d.fileName || "Dokumentum")} ---\n${cleanText}`;
      })
      .join("\n\n");

    const prompt = [
      `Készíts pontosan ${count} darab magyar nyelvű, állatorvosi ${level === "exam" ? "szigorlati / államvizsga szintű klinikai" : "kollokviumi"} feleletválasztós tesztkérdést a megadott tananyagok alapján.`,
      "Minden kérdéshez adj 4 tömör választ (options), 1 helyes indexet (correctIndex: 0-3), rövid magyarázatot (explanation) és a forrás fájl nevét (source).",
      "Válaszolj KIZÁRÓLAG érvényes JSON objektummal az alábbi sémában:",
      '{"questions":[{"question":"...","options":["...","...","...","..."],"correctIndex":0,"explanation":"...","source":"..."}]}',
      "",
      combinedText,
    ].join("\n");

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(GEMINI_MODEL)}:generateContent?key=${encodeURIComponent(GEMINI_API_KEY)}`;
    const geminiRes = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          responseMimeType: "application/json",
          temperature: 0.3,
          maxOutputTokens: 8192,
        },
      }),
    });

    const geminiData = await geminiRes.json().catch(() => ({}));
    if (!geminiRes.ok) {
      return {
        httpErrorStatus: geminiRes.status,
        errorMessage: geminiData?.error?.message || `Gemini API hiba (${geminiRes.status})`,
      };
    }

    const rawText =
      geminiData?.candidates?.[0]?.content?.parts
        ?.map((p) => p.text || "")
        .join("")
        .trim() || "";

    const cleanedJson = rawText
      .replace(/^```json\s*/i, "")
      .replace(/^```\s*/i, "")
      .replace(/```$/i, "")
      .trim();

    let parsed;
    try {
      parsed = JSON.parse(cleanedJson);
    } catch {
      return {
        parseError: true,
        finishReason: geminiData?.candidates?.[0]?.finishReason,
      };
    }

    const questions = extractQuestionsFromParsed(parsed).slice(0, count);
    return { questions };
  };

  try {
    let result = await runGeminiBatch(45000);

    if (result.httpErrorStatus) {
      console.error("Gemini API HTTP hiba:", result.httpErrorStatus, result.errorMessage);
      return res.status(result.httpErrorStatus).json({ error: result.errorMessage });
    }

    if (result.parseError) {
      console.error("JSON parse hiba, finishReason:", result.finishReason);
      return res.status(502).json({
        error: "A Gemini válasza nem volt érvényes JSON formátumú.",
      });
    }

    if (!result.questions?.length) {
      result = await runGeminiBatch(24000);
      if (result.httpErrorStatus) {
        return res.status(result.httpErrorStatus).json({ error: result.errorMessage });
      }
      if (result.parseError || !result.questions?.length) {
        return res.status(502).json({ error: "A Gemini nem adott vissza kérdéseket." });
      }
    }

    return res.json({
      ok: true,
      engine: `Gemini Proxy (${GEMINI_MODEL})`,
      questions: result.questions,
    });
  } catch (err) {
    console.error("Szerveroldali generálási hiba:", err);
    return res.status(500).json({
      error: err?.message || "Szerveroldali generálási hiba",
    });
  }
});

app.listen(PORT, () => {
  console.log(`API fut a ${PORT} porton`);
});
