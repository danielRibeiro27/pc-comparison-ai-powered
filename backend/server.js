require("dotenv").config();
const express = require("express");
const cors = require("cors");
const multer = require("multer");
const axios = require("axios");
const cheerio = require("cheerio");
const OpenAI = require("openai");

const app = express();
const upload = multer({ storage: multer.memoryStorage() });

app.use(cors());
app.use(express.json());
app.use(express.static("../frontend"));

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

// Validate that a URL is safe to fetch (public http/https only, no private IPs)
function validateUrl(rawUrl) {
  let parsed;
  try { parsed = new URL(rawUrl); } catch { throw new Error("URL inválida."); }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Apenas URLs http/https são permitidas.");
  }
  const host = parsed.hostname.toLowerCase();
  // Block private/loopback ranges to prevent SSRF
  if (
    host === "localhost" ||
    host.startsWith("127.") ||
    host.startsWith("10.") ||
    host.startsWith("192.168.") ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    host === "0.0.0.0" ||
    host.endsWith(".internal") ||
    host.endsWith(".local")
  ) {
    throw new Error("URL aponta para um endereço privado não permitido.");
  }
  return parsed.toString();
}

// Scrape a URL and return page text
async function scrapeUrl(url) {
  const safeUrl = validateUrl(url);
  const { data } = await axios.get(safeUrl, {
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
      Accept: "text/html,application/xhtml+xml",
    },
    timeout: 15000,
  });
  const $ = cheerio.load(data);
  $("script, style, nav, footer, header, aside").remove();
  const text = $("body").text().replace(/\s+/g, " ").trim().slice(0, 12000);
  return text;
}

// Build the prompt for the AI
function buildPrompt(componentType, pageText, url) {
  return `You are a data extraction assistant. Extract product offer data from the following page content scraped from: ${url}

Component type: ${componentType}

Page content:
${pageText}

Return a single JSON object with the following fields (use null for missing values, never invent values):
- store: string (store/shop name)
- url: string (the product URL)
- name: string (full product name)
- brand: string
- model: string
- sku: string (SKU, EAN, or part number)
- price: number (current price in BRL)
- original_price: number (original/promotional price if different)
- installments: string (e.g. "12x R$299,00")
- availability: string
- warranty: string
- shipping: string
- delivery_time: string
- image: string (main image URL)
- specs: object (key-value pairs of technical specifications relevant to ${componentType})
- extra: object (any other relevant data found)

For GPU specs include: chipset, vram, memory_type, bus_width, boost_clock, tdp, connectors, dimensions
For CPU specs include: socket, cores, threads, base_clock, boost_clock, cache, tdp, integrated_graphics
For Motherboard specs include: socket, chipset, form_factor, ram_slots, max_ram, pcie_slots, m2_slots, sata_ports, usb_ports
For RAM specs include: capacity, type, speed, latency, form_factor
For SSD specs include: capacity, interface, form_factor, read_speed, write_speed
For PSU specs include: wattage, efficiency, modular, certification

Return ONLY the JSON object, no explanation.`;
}

// POST /api/scrape - process a URL with AI
app.post("/api/scrape", async (req, res) => {
  const { url, componentType } = req.body;
  if (!url || !componentType) {
    return res.status(400).json({ error: "url and componentType are required" });
  }

  try {
    const pageText = await scrapeUrl(url);

    const completion = await openai.chat.completions.create({
      model: "gpt-4o-mini",
      messages: [{ role: "user", content: buildPrompt(componentType, pageText, url) }],
      response_format: { type: "json_object" },
      temperature: 0,
    });

    const offer = JSON.parse(completion.choices[0].message.content);
    if (!offer.url) offer.url = url;
    res.json(offer);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message || "Failed to process URL" });
  }
});

// POST /api/csv - parse an uploaded CSV
app.post("/api/csv", upload.single("file"), (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: "No file uploaded" });
  }

  try {
    const text = req.file.buffer.toString("utf-8");
    const offers = parseCsv(text);
    res.json(offers);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message || "Failed to parse CSV" });
  }
});

function parseCsv(text) {
  const lines = text.trim().split(/\r?\n/);
  if (lines.length < 2) throw new Error("CSV must have at least a header row and one data row");

  const headers = splitCsvLine(lines[0]);
  const offers = [];

  for (let i = 1; i < lines.length; i++) {
    if (!lines[i].trim()) continue;
    const values = splitCsvLine(lines[i]);
    const obj = {};
    headers.forEach((h, idx) => {
      obj[h.trim()] = values[idx] !== undefined ? values[idx].trim() : "";
    });

    // Try to group spec-like keys into specs object
    const coreFields = new Set([
      "store","url","name","brand","model","sku","price","original_price",
      "installments","availability","warranty","shipping","delivery_time","image",
    ]);
    const specs = {};
    const offer = {};
    for (const [k, v] of Object.entries(obj)) {
      if (coreFields.has(k)) {
        offer[k] = v;
      } else {
        specs[k] = v;
      }
    }
    if (Object.keys(specs).length) offer.specs = specs;
    if (offer.price) offer.price = parseFloat(String(offer.price).replace(",", ".")) || null;
    if (offer.original_price) offer.original_price = parseFloat(String(offer.original_price).replace(",", ".")) || null;
    offers.push(offer);
  }

  return offers;
}

function splitCsvLine(line) {
  const MAX_LINE = 100_000; // cap to avoid unbounded iteration over user input
  const safeLen = Math.min(line.length, MAX_LINE);
  const result = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < safeLen; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      result.push(current);
      current = "";
    } else {
      current += ch;
    }
  }
  result.push(current);
  return result;
}

const PORT = process.env.PORT || 3001;
app.listen(PORT, () => console.log(`Backend running on http://localhost:${PORT}`));
