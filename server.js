// ===== IMPORTS =====
import express from "express";
import multer from "multer";
import fs from "fs";
import dotenv from "dotenv";
import Groq from "groq-sdk";
import path from "path";
import { fileURLToPath } from "url";
import crypto from "crypto";

// ===== ENV =====
dotenv.config();

// ===== FIX __dirname FOR ES MODULES =====
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// ===== APP =====
const app = express();

// ===== SERVE FRONTEND =====
app.use(express.static(__dirname));

app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "index.html"));
});

// ===== SERVE AUDIO FILE =====
app.get("/response.mp3", (req, res) => {
  const audioPath = path.join(__dirname, "response.mp3");
  if (fs.existsSync(audioPath)) {
    res.setHeader('Content-Type', 'audio/mpeg');
    res.sendFile(audioPath);
  } else {
    res.status(404).send("Audio not found");
  }
});

// ===== FILE UPLOAD =====
const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, "uploads/");
  },
  filename: function (req, file, cb) {
    const hash = crypto.createHash('md5').update(file.originalname + Date.now()).digest('hex');
    const ext = path.extname(file.originalname); // Get the original file extension
    cb(null, hash + ext); // Save with extension
  }
});

const upload = multer({ storage: storage });

// ===== GROQ =====
if (!process.env.GROQ_API_KEY) {
  console.error("❌ ERROR: GROQ_API_KEY is not set in .env file!");
  process.exit(1);
}

const groq = new Groq({
  apiKey: process.env.GROQ_API_KEY,
});

// ===== VOICE CHAT API =====
app.post("/voice-chat", upload.single("audio"), async (req, res) => {
  try {
    if (!req.file) {
      throw new Error("No audio file received");
    }

    console.log("📁 File received:", {
      filename: req.file.filename,
      size: req.file.size,
      mimetype: req.file.mimetype
    });

    // 1️⃣ Speech → Text (using Groq Whisper)
    console.log("🎤 Transcribing audio...");
    const transcription = await groq.audio.transcriptions.create({
      file: fs.createReadStream(req.file.path),
      model: "whisper-large-v3-turbo",
      response_format: "json",
      language: "en",
      temperature: 0.0,
    });

    const userText = transcription.text;
    console.log("✅ Transcription:", userText);

    // 2️⃣ Text → AI (using Groq LLaMA)
    console.log("🤖 Getting AI response...");
    const chat = await groq.chat.completions.create({
      model: "llama-3.3-70b-versatile",
      messages: [
        {
          role: "system",
          content: "You are a helpful voice assistant. Keep responses concise and conversational."
        },
        {
          role: "user",
          content: userText
        }
      ],
      temperature: 0.7,
      max_tokens: 1024,
    });

    const aiText = chat.choices[0].message.content;
    console.log("✅ AI response:", aiText);

    // 3️⃣ AI → Voice (using browser's Web Speech API on frontend)
    // Note: Groq doesn't have TTS yet, so we'll send text back
    // and let the browser handle speech synthesis

    // Clean up uploaded file
    fs.unlinkSync(req.file.path);

    res.json({
      you_said: userText,
      ai_said: aiText,
      audio: null, // Will use browser TTS instead
    });

    console.log("✅ Request completed successfully\n");

  } catch (err) {
    console.error("❌ ERROR:", err.message);
    console.error("Full error:", err);
    
    // Clean up uploaded file even on error
    if (req.file && fs.existsSync(req.file.path)) {
      fs.unlinkSync(req.file.path);
    }

    res.status(500).json({ 
      error: err.message,
      details: err.response?.data || "No additional details"
    });
  }
});

// ===== START SERVER =====
app.listen(3000, '0.0.0.0', () => {
  console.log("✅ Server running at http://localhost:3000");
  console.log("🌐 Network access at http://172.20.10.13:3000");
  console.log("📝 Using Groq API for speech-to-text and chat");
  console.log("🔊 Using browser's Web Speech API for text-to-speech\n");
});