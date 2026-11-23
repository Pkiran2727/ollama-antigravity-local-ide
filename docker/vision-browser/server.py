import os
import base64
import asyncio
from typing import Optional, Dict, Any
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from playwright.async_api import async_playwright, Browser, BrowserContext, Page

app = FastAPI(
    title="Antigravity Chromium Vision Subagent",
    description="Unlimited local Chromium browser automation & vision analysis microservice",
    version="1.0.0"
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Global browser instance
_playwright = None
_browser: Optional[Browser] = None
_context: Optional[BrowserContext] = None
_page: Optional[Page] = None
_lock = asyncio.Lock()

async def get_or_create_page() -> Page:
    global _playwright, _browser, _context, _page
    async with _lock:
        if _playwright is None:
            _playwright = await async_playwright().start()
        if _browser is None or not _browser.is_connected():
            _browser = await _playwright.chromium.launch(
                headless=True,
                args=["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage"]
            )
            _context = await _browser.new_context(
                viewport={"width": 1280, "height": 800},
                user_agent="Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 AntigravityVision/1.0"
            )
            _page = await _context.new_page()
        return _page

class NavigateRequest(BaseModel):
    url: str
    timeout_ms: Optional[int] = 15000

class ActionRequest(BaseModel):
    action: str  # click, fill, press, scroll
    selector: Optional[str] = None
    text: Optional[str] = None
    timeout_ms: Optional[int] = 5000

class VisionInspectRequest(BaseModel):
    url: str
    timeout_ms: Optional[int] = 15000
    capture_screenshot: Optional[bool] = True

@app.get("/health")
async def health():
    return {
        "status": "online",
        "service": "Antigravity Chromium Vision Subagent",
        "browser": "Chromium (Playwright)",
        "unlimited": True
    }

@app.post("/browser/navigate")
async def navigate(req: NavigateRequest):
    try:
        page = await get_or_create_page()
        url = req.url
        if not url.startswith("http://") and not url.startswith("https://") and not url.startswith("data:"):
            url = f"http://{url}"

        response = await page.goto(url, timeout=req.timeout_ms, wait_until="load")
        title = await page.title()
        status_code = response.status if response else 200

        return {
            "success": True,
            "url": page.url,
            "title": title,
            "status": status_code
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Navigation failed: {str(e)}")

@app.post("/browser/screenshot")
async def screenshot():
    try:
        page = await get_or_create_page()
        png_bytes = await page.screenshot(full_page=False)
        b64 = base64.b64encode(png_bytes).decode("utf-8")
        return {
            "success": True,
            "screenshot_b64": b64,
            "data_url": f"data:image/png;base64,{b64}"
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Screenshot capture failed: {str(e)}")

@app.post("/browser/action")
async def execute_action(req: ActionRequest):
    try:
        page = await get_or_create_page()
        action = req.action.lower()

        if action == "click":
            if not req.selector:
                raise HTTPException(status_code=400, detail="Selector required for click action")
            await page.click(req.selector, timeout=req.timeout_ms)
            msg = f"Clicked selector: {req.selector}"

        elif action in ["fill", "type"]:
            if not req.selector or req.text is None:
                raise HTTPException(status_code=400, detail="Selector and text required for fill/type")
            await page.fill(req.selector, req.text, timeout=req.timeout_ms)
            msg = f"Filled text into {req.selector}"

        elif action == "press":
            key = req.text or "Enter"
            if req.selector:
                await page.press(req.selector, key, timeout=req.timeout_ms)
            else:
                await page.keyboard.press(key)
            msg = f"Pressed key {key}"

        elif action == "scroll":
            pixels = int(req.text) if (req.text and req.text.isdigit()) else 500
            await page.evaluate(f"window.scrollBy(0, {pixels})")
            msg = f"Scrolled by {pixels}px"

        elif action == "evaluate":
            eval_res = await page.evaluate(req.text or "")
            msg = f"Evaluated: {str(eval_res)}"

        else:
            raise HTTPException(status_code=400, detail=f"Unknown action: {action}")

        # Capture post-action screenshot
        png_bytes = await page.screenshot()
        b64 = base64.b64encode(png_bytes).decode("utf-8")

        return {
            "success": True,
            "message": msg,
            "url": page.url,
            "title": await page.title(),
            "screenshot_b64": b64,
            "data_url": f"data:image/png;base64,{b64}"
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Action '{req.action}' failed: {str(e)}")

@app.post("/browser/vision-inspect")
async def vision_inspect(req: VisionInspectRequest):
    try:
        page = await get_or_create_page()
        url = req.url
        if not url.startswith("http://") and not url.startswith("https://") and not url.startswith("data:"):
            url = f"http://{url}"

        # Navigate
        res = await page.goto(url, timeout=req.timeout_ms, wait_until="load")
        await asyncio.sleep(0.5) # allow render
        title = await page.title()

        # Capture Vision Screenshot
        png_bytes = await page.screenshot()
        b64 = base64.b64encode(png_bytes).decode("utf-8")

        # Extract structured elements for LLM reasoning
        dom_summary = await page.evaluate("""() => {
            const getTexts = (sel) => Array.from(document.querySelectorAll(sel)).map(e => e.innerText.trim()).filter(Boolean).slice(0, 8);
            const getInputs = () => Array.from(document.querySelectorAll('input, textarea, select')).map(e => ({
                tag: e.tagName.toLowerCase(),
                id: e.id || null,
                name: e.name || null,
                type: e.type || 'text',
                placeholder: e.placeholder || null
            })).slice(0, 10);
            const getButtons = () => Array.from(document.querySelectorAll('button, [role="button"], a.btn')).map(b => b.innerText.trim() || b.id || 'unnamed').filter(Boolean).slice(0, 10);

            return {
                h1: getTexts('h1'),
                h2: getTexts('h2'),
                buttons: getButtons(),
                inputs: getInputs(),
                bodyTextSample: document.body.innerText.replace(/\\s+/g, ' ').substring(0, 500)
            };
        }""")

        return {
            "success": True,
            "url": page.url,
            "title": title,
            "status": res.status if res else 200,
            "screenshot_b64": b64,
            "data_url": f"data:image/png;base64,{b64}",
            "dom": dom_summary
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Vision inspection failed: {str(e)}")

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=5050)
