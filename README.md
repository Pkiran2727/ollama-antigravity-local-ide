# 🚀 Ollama Antigravity IDE (Cross-Platform Standalone)

[![M8ven Score](https://m8ven.ai/badge/mcp/pkiran2727-ollama-antigravity-local-ide-w9aehx?v=33106e3cf04665278c0f87984785d4a1)](https://m8ven.ai/mcp/pkiran2727-ollama-antigravity-local-ide-w9aehx?s=readme)

100% ఓపెన్ సోర్స్, ప్రైవేట్, మరియు కంప్లీట్ లోకల్ AI ఆధారిత **Antigravity IDE**.
Google Antigravity & Cursor రూపొందించిన అధికారిక **Code-OSS Distro Architecture** పద్ధతిలోనే ఇది తయారు చేయబడింది. 

ఇది **Linux** మరియు **Windows** రెండింటిలోనూ ఎటువంటి ఇన్‌స్టాలేషన్ లేకుండా **Portable Mode** లో నేరుగా పనిచేస్తుంది!

---

## 🌟 ముఖ్య ఫీచర్లు (Key Features)

### 1. 🎯 Complete Model Freedom (No Auto-Overwrite)
- Ollama లోని ఏ మోడల్‌నైనా (`deepseek-r1:14b`, `qwen2.5-coder:14b`, `llama3.1:8b`, మొదలైనవి) మీరు సెలెక్ట్ చేసుకున్న మోడల్ మాత్రమే 100% రెస్పాన్స్ ఇస్తుంది. బ్యాక్‌గ్రౌండ్‌లో ఎట్టి పరిస్థితుల్లోనూ మారదు.

### 2. 🧠 Reasoning Levels (Low | Medium | High)
యాంటిగ్రావిటీ హెడర్ లోని సెగ్మెంటెడ్ పిల్ `[ ⚡ Low | ⚖ Med | 🧠 High ]` ద్వారా రీజనింగ్ మోడల్స్ (DeepSeek-R1, Qwen2.5) ఆలోచనా బడ్జెట్‌ను మార్చుకోవచ్చు:
- **⚡ Low (~2,048 tokens):** వేగవంతమైన రెస్పాన్స్. చిన్న చిన్న కోడ్ మార్పులు, సింటాక్స్ ఫిక్స్‌లు, మరియు ఫాస్ట్ స్క్రిప్టింగ్ కోసం ఉపయోగపడుతుంది.
- **⚖ Medium (~8,192 tokens):** సమతుల్య ఆలోచన (Balanced Reasoning). రోజువారీ డెవలప్‌మెంట్, ఎడ్జ్ కేసులు పరిశీలించి నాణ్యమైన కోడ్ రాయడానికి డిఫాల్ట్ ఎంపిక.
- **🧠 High (~32,768 tokens):** డీప్ రీజనింగ్ (Exhaustive Chain-of-Thought). క్లిష్టమైన ఆర్కిటెక్చర్ అనాలిసిస్, పెద్ద అల్గోరిథమ్‌లు, మరియు గహనమైన బగ్ హంటింగ్ కోసం.

### 3. 🌐 Unlimited Local Chromium Vision Subagent
- Google Antigravity లో క్లౌడ్ ఆధారిత Chrome పరిమితులతో ఉంటుంది. కానీ మన ప్రాజెక్ట్‌లో **Playwright + Chromium Headless Microservice (Docker Port 5050)** ద్వారా పూర్తిగా లోకల్‌గా, అన్‌లిమిటెడ్‌గా పనిచేస్తుంది.
- చాట్ బాక్స్‌లో `@browser http://localhost:3000` అని టైప్ చేసినా లేదా హెడర్ లోని `[ 🌐 Vision ]` ఐకాన్ క్లిక్ చేసినా:
  - క్రోమియం స్వయంగా వెబ్‌పేజీని ఓపెన్ చేస్తుంది.
  - ఫుల్-రిజల్యూషన్ స్క్రీన్‌షాట్ తీసుకుంటుంది.
  - పేజీలోని హెడింగ్స్, బటన్స్, ఇన్‌పుట్స్ (DOM) సేకరించి AI మోడల్‌కు అందిస్తుంది.
  - చాట్ లో స్క్రీన్‌షాట్ ప్రివ్యూ కనిపిస్తుంది.

### 4. ⌨️ Antigravity Tab (Ghost Autocomplete)
- ఎడిటర్‌లో కోడ్ టైప్ చేస్తున్నప్పుడు రియల్-టైమ్ ఘోస్ట్ టెక్స్ట్ (FIM - Fill-in-the-Middle) సూచనలు వస్తాయి.
- కీబోర్డ్‌పై **`Tab`** ప్రెస్ చేయగానే ఆ కోడ్ ఆటోమేటిక్‌గా ఇన్సర్ట్ అవుతుంది! సెట్టింగ్స్‌లో దీనిని సులభంగా ఆన్/ఆఫ్ చేసుకోవచ్చు.

### 5. ⚡ Inline Edit (`Ctrl + I`)
- ఎడిటర్‌లో ఏదైనా కోడ్ సెలెక్ట్ చేసి (లేదా కర్సర్ ఉంచి) **`Ctrl + I`** నొక్కితే ప్రాంప్ట్ బాక్స్ ఓపెన్ అవుతుంది.
- "Add error handling", "Refactor to async/await", లేదా "Write docstrings" అని చెప్పగానే, AI క్షణాల్లో కోడ్‌ను అక్కడికక్కడే మార్చేస్తుంది! (ఎప్పుడైనా `Ctrl + Z` తో అన్‌డూ చేయవచ్చు).

### 6. 🤖 Autonomous Agent Mode (Auto-Pilot with Local Tools)
- హెడర్ లో **`[ 🤖 Agent ]`** మోడ్‌కి స్విచ్ అవ్వడం ద్వారా మల్టీ-స్టెప్ అటానమస్ ఏజెంట్ యాక్టివేట్ అవుతుంది.
- ఏజెంట్‌కు లోకల్ టూల్స్ ఉంటాయి:
  - `execute_terminal`: టెర్మినల్ కమాండ్స్ రన్ చేసి అవుట్‌పుట్ చూస్తుంది.
  - `read_file` & `write_file`: వర్క్‌స్పేస్ లోని ఫైల్స్ చదవడం మరియు కొత్త ఫైల్స్ రాయడం.
  - `list_dir`: ఫోల్డర్ లోని ఫైల్స్ లిస్ట్ చేయడం.
  - `browser_inspect`: క్రోమియం ద్వారా వెబ్ పేజీలు తనిఖీ చేయడం.

### 7. ⚙️ Full Antigravity AI Settings Drawer
హెడర్ లోని గేర్ ఐకాన్ **`[ ⚙ ]`** క్లిక్ చేస్తే పూర్తి సెట్టింగ్స్ ప్యానెల్ ఓపెన్ అవుతుంది:
- **Antigravity Tab Toggle:** Ghost autocomplete ఆన్/ఆఫ్
- **Reasoning Effort:** Low / Medium / High
- **Context Window:** 8K, 16K, 32K, 64K, 128K టోకెన్స్
- **Temperature Slider:** 0.0 (ఖచ్చితమైన కోడ్) నుండి 1.0 (క్రియేటివ్) వరకు
- **Ollama Server Endpoint:** `http://127.0.0.1:11434`
- **Vision Subagent Endpoint:** `http://localhost:5050`
- **Free MCP Servers Status:** Filesystem, Git, Fetch, Chromium Vision, Inline Edit, Agent Loop

### 8. 🐳 Docker Microservices Architecture
- `docker/docker-compose.yml` ద్వారా Vision Subagent మరియు ఫ్రీ MCP సర్వర్లు ఐసోలేటెడ్ మైక్రోసర్వీసెస్‌గా రన్ అవుతాయి.
- సిస్టమ్‌లో ఏ విధమైన అనవసరమైన వీడియో రికార్డింగ్‌లు లేదా చెత్త ఫైల్స్ లేకుండా క్లీన్ డెవలప్‌మెంట్ ఎన్విరాన్‌మెంట్.

---

## 🔌 Configure Your Own Ollama Server

You do **not** need to edit any source code or change any hardcoded IP address to use your own Ollama server or models.

### Quick Start (Fresh Clone)

1. **Clone the repository:**
   ```bash
   git clone https://github.com/Pkiran2727/ollama-antigravity-local-ide.git
   cd ollama-antigravity-local-ide
   ```
2. **Install dependencies:**
   ```bash
   npm install
   ```
3. **Install and start Ollama** on your machine or private-network server (default port `11434`). Pull at least one model using `ollama pull <model-name>`.
4. **Start the application:**
   - Standalone Electron IDE: `npm start`
   - Packaged Linux IDE: `./run-linux.sh`
5. **Open Settings → Ollama Server Connection:**
   - In the standalone IDE, click the **⚙️ Settings** icon in the left activity bar (or click the header status pill).
   - In Antigravity Cascade, open **Settings (⚙️) → Ollama Server Connection**.
6. **Enter your Ollama Server URL / IP Address:**
   - Same computer (default): `http://127.0.0.1:11434`
   - Another computer on your private network: `http://192.168.1.50:11434`
   - Custom hostname: `http://my-ollama-server:11434`
7. Click **Test Connection** to verify reachability and discover installed models.
8. Click **Refresh Models** if needed, then select any model detected on your server from the dropdown.
9. Click **Save Settings**. Your endpoint and selected model are persisted in user-level configuration (`~/.antigravity/ollama-config.json`) across restarts and never committed to Git.

### Troubleshooting & Network Security

- **Remote LAN Server:** If Ollama runs on another machine on your LAN, the server owner must configure Ollama to listen on that private network interface (e.g. `OLLAMA_HOST=0.0.0.0:11434`) and allow port `11434` in the host firewall.
- **Security Warning:** Standard `http://` connections over a LAN are unencrypted. Only connect to Ollama servers you trust, and **never** expose an unauthenticated Ollama server directly to the public internet.

---

## 🖥️ ఎలా రన్ చేయాలి? (How to Run)

### 1. Docker Microservices రన్ చేయడం (Vision Subagent):
```bash
cd /Content/AI-PROJECTS/Ollama_Antigravity/docker
./start-microservices.sh
```
*(Windows లో `start-microservices.bat` పై డబుల్ క్లిక్ చేయండి)*

### 2. Linux లో IDE రన్ చేయడం:
```bash
cd /Content/AI-PROJECTS/Ollama_Antigravity
./run-linux.sh
```

### 3. Windows లో IDE రన్ చేయడం:
1. నేరుగా **`ollama-antigravity-windows`** ఫోల్డర్ లోకి వెళ్ళండి.
2. అందులోని **`run.bat`** లేదా **`Antigravity.exe`** పై డబుల్ క్లిక్ చేయండి!
3. ఎటువంటి Node.js, Python లేదా అదనపు సాఫ్ట్‌వేర్ ఇన్‌స్టాల్ చేయనవసరం లేదు!

---

## 📂 మైక్రోసర్వీసెస్ & ప్రాజెక్ట్ నిర్మాణం

```text
/Content/AI-PROJECTS/Ollama_Antigravity/
├── docker/
│   ├── docker-compose.yml               <-- Docker Microservices Stack
│   ├── vision-browser/                  <-- Chromium Vision Subagent
│   │   ├── Dockerfile
│   │   ├── requirements.txt
│   │   └── server.py                    <-- FastAPI + Playwright Chromium
│   ├── mcp-config/
│   │   └── mcp_config.json              <-- Free MCP Servers (Filesystem, Git, Fetch)
│   ├── start-microservices.sh           <-- Linux Microservices Launcher
│   └── start-microservices.bat          <-- Windows Microservices Launcher
│
├── antigravity-source/                  <-- కస్టమ్ IDE ఎక్స్‌టెన్షన్స్ & UI
│   ├── extensions/antigravity-cascade/
│   │   ├── extension.js                 <-- Ollama Streaming & Chromium Vision Client
│   │   ├── media/cascade.css            <-- Antigravity Theme & Settings Drawer
│   │   ├── media/cascade.js             <-- Webview Engine & Reasoning Pills
│   │   └── package.json
│   └── scripts/
│       └── deploy-to-distros.js         <-- Linux & Windows Auto-Sync Script
│
├── ollama-antigravity-linux/            <-- Linux Portable Standalone IDE
├── ollama-antigravity-windows/          <-- Windows Portable Standalone IDE
├── run-linux.sh                         <-- Linux App Launcher
└── run-windows.bat                      <-- Windows App Launcher
```
