const express = require('express');
const path = require('path');
const fs = require('fs');
const compression = require('compression');

const app = express();
app.use(compression());

// Serve front-end if you drop your index.html into ./public
const PUBLIC_DIR = path.join(__dirname, 'public');
if (fs.existsSync(PUBLIC_DIR)) {
  app.use(express.static(PUBLIC_DIR));
}

// Simple in-memory cache
let STRAINS = null;
function loadStrains() {
  if (!STRAINS) {
    // pick the dataset you want
    const candidateFiles = [
      path.join(__dirname, 'data', 'strains-500.min.json'),
      path.join(__dirname, 'data', 'strains-150.min.json'),
      path.join(__dirname, 'data', 'strains.min.json')
    ];
    const file = candidateFiles.find(f => fs.existsSync(f));
    if (!file) {
      throw new Error('No strains JSON found in ./data');
    }
    STRAINS = JSON.parse(fs.readFileSync(file, 'utf8'));
    console.log(`Loaded ${STRAINS.length} strains from ${file}`);
  }
  return STRAINS;
}

// Health check
app.get('/api/health', (_req, res) => res.json({ ok: true }));

// Return the entire dataset (front-end can score client-side)
app.get('/api/strains', (_req, res) => {
  try {
    res.json(loadStrains());
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Optional: server-side recommendations (same scoring as the front-end)
app.get('/api/recommendations', (req, res) => {
  try {
    const STRAINS = loadStrains();
    const q = (name) => (req.query[name] || '').toString().toLowerCase();
    const arr = (name) => q(name).split(',').filter(Boolean);

    const prefs = {
      mood: arr('mood'),
      symptoms: arr('symptoms'),
      terpenes: arr('terpenes'),
      type: arr('type'),
      experience: arr('experience'),
    };

    function scoreStrain(s) {
      let score = 0;
      const pos = (s.effects?.positive) || [];
      const med = (s.effects?.medical) || [];
      const terps = (s.terpenes || []).map(t => String(t).toLowerCase());
      const type = String(s.type || '').toLowerCase();
      const maxTHC = s.thc?.max;

      prefs.mood.forEach(m => { if (pos.includes(m)) score += 3; });
      prefs.symptoms.forEach(x => { if (med.includes(x)) score += 3; });
      prefs.terpenes.forEach(t => { if (terps.includes(t)) score += 2; });

      if (prefs.type.length) {
        if (prefs.type.includes('indica') && type.includes('indica')) score += 1;
        if (prefs.type.includes('sativa') && type.includes('sativa')) score += 1;
        if (prefs.type.includes('hybrid') && type.includes('hybrid')) score += 1;
        if (prefs.type.includes('cbd') && (type.includes('high cbd') || type === 'cbd')) score += 1;
        if (prefs.type.includes('thc') && type.includes('high thc')) score += 1;
        if (prefs.type.includes('balanced') && type.includes('balanced')) score += 1;
      }

      if (typeof maxTHC === 'number') {
        if (prefs.experience.includes('mild') && maxTHC < 10) score += 2;
        if (prefs.experience.includes('strong') && maxTHC >= 20) score += 2;
        if (prefs.experience.includes('long-lasting') && maxTHC >= 20) score += 1;
        if (prefs.experience.includes('quick-onset') && maxTHC >= 15) score += 1;
      }
      return score;
    }

    const ranked = STRAINS
      .map(s => ({ s, score: scoreStrain(s) }))
      .filter(x => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 24)
      .map(x => x.s);

    res.json(ranked);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Server listening on http://localhost:${PORT}`));