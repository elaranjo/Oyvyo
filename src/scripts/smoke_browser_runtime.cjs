/* eslint-disable @typescript-eslint/no-var-requires */
// Isolated Chromium fixture + Rust action policy + real CDP actions. The first
// action-planner request uses a deterministic Ollama protocol fixture so this
// smoke tests execution rather than small-model sampling variance.
// Never downloads models or touches the user's normal browser profile.
require("ts-node/register/transpile-only");
const { app, BrowserWindow } = require("electron");
const http = require("node:http");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const assert = require("node:assert/strict");
const { EmbeddedModels } = require("../ai/embedded_models");
const { VisualPerceptionLayer } = require("../ai/visual_perception");
const { HumanInteraction } = require("../ai/human_interaction");
const { ActionAgent } = require("../agents/action_agent");
const { runBrowserTask } = require("../core/browser_task_runtime");
const { RustSidecarClient } = require("../core/rust_sidecar_client");

const temp = fs.mkdtempSync(path.join(os.tmpdir(), "oyvyo-browser-smoke-"));
app.setPath("userData", temp);
const fixture = `<!doctype html><html><body>
  <h1>Reservas</h1><button role="tab">Hospedagens</button><button role="tab" id="flights">Passagens</button>
  <a role="menuitem" id="history" href="#history" style="display:none">Reservas recentes</a><button role="menuitem" id="details" style="display:none">Detalhes</button>
  <section id="forms" style="display:none">
    <label>Origem <input id="origin-field" role="combobox" aria-autocomplete="list" aria-expanded="false" placeholder="Origem"></label>
    <ul id="origin-list" role="listbox" hidden><li id="origin-option" role="option">Rio de Janeiro, RJ</li></ul>
    <label>Destino <input id="destination-field" role="combobox" aria-autocomplete="list" aria-expanded="false" placeholder="Destino"></label>
    <ul id="destination-list" role="listbox" hidden><li id="destination-option" role="option">São Paulo, SP</li></ul>
    <label>Partida <input id="departure-field" readonly aria-label="Partida"></label>
    <div id="calendar" role="grid" hidden><button id="departure-date" role="gridcell">14 October 2026</button></div>
    <output id="form-result"></output>
  </section>
  <main id="content">Escolha Passagens para abrir o formulário de voos.</main>
  <script>
    window.clickCounts={flights:0,history:0,details:0};window.selectionCounts={origin:0,destination:0};
    document.getElementById('flights').onclick=()=>{window.clickCounts.flights++;document.getElementById('content').innerHTML='<h2>Busca de voos</h2>';};
    document.getElementById('history').onclick=e=>{e.preventDefault();window.clickCounts.history++;document.getElementById('content').innerHTML='<h2>Histórico</h2>';};
    document.getElementById('details').onclick=()=>{window.clickCounts.details++;document.getElementById('content').innerHTML='<h2>Detalhes da reserva</h2>';};
    for(const [id,listId,optionId,label,key] of [['origin-field','origin-list','origin-option','Rio de Janeiro, RJ','origin'],['destination-field','destination-list','destination-option','São Paulo, SP','destination']]){
      const field=document.getElementById(id),list=document.getElementById(listId),option=document.getElementById(optionId);
      field.addEventListener('input',()=>{list.hidden=false;field.setAttribute('aria-expanded','true');});
      option.addEventListener('click',()=>{field.value=label;field.setAttribute('aria-expanded','false');field.dispatchEvent(new Event('change',{bubbles:true}));list.hidden=true;window.selectionCounts[key]++;});
    }
    document.getElementById('departure-field').addEventListener('click',()=>{document.getElementById('calendar').hidden=false;});
    document.getElementById('departure-date').addEventListener('click',()=>{document.getElementById('departure-field').value='2026-10-14';document.getElementById('calendar').hidden=true;});
  </script>
  </body></html>`;
const server = http.createServer((_request, response) => {
  response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  response.end(fixture);
});
let plannerRequests = 0;
let visionAssessmentRequests = 0;
const plannerServer = http.createServer((request, response) => {
  let body = "";
  request.setEncoding("utf8");
  request.on("data", (chunk) => (body += chunk));
  request.on("end", () => {
    try {
      assert.equal(request.url, "/api/chat");
      const payload = JSON.parse(body);
      const messages = payload?.messages ?? [];
      const currentMessage = messages.at(-1) ?? {};
      const prompt = currentMessage.content ?? "";
      let action;
      if (prompt.includes("Verify the consequence of one browser action")) {
        const hasImage = Array.isArray(currentMessage.images) &&
          currentMessage.images.some((image) => typeof image === "string" && image.length > 0);
        if (hasImage) visionAssessmentRequests++;
        action = {
          effect: "confirmed",
          impact: "nonblocking",
          evidence: hasImage
            ? ["before_page", "after_page", "visual_after"]
            : ["before_page", "after_page"],
          uncertainty: null
        };
      } else if (prompt.includes("TASK COMPLETION ASSESSMENT")) {
        const hasImage = Array.isArray(currentMessage.images) &&
          currentMessage.images.some((image) => typeof image === "string" && image.length > 0);
        if (hasImage) visionAssessmentRequests++;
        const proposedQuote = prompt.match(/Proposed exact page quote: ([^\n]*)/)?.[1] ?? "";
        action = {
          status: "complete",
          completed: true,
          quote: proposedQuote && !proposedQuote.startsWith("None") ? proposedQuote : null,
          confidence: 0.98,
          evidence: hasImage ? ["page_after", "visual_after"] : ["page_after"],
          explanation: "The requested delivery is visible in the current page observation."
        };
      } else {
        plannerRequests++;
        const pageText = prompt.split("\nPAGE TEXT:\n")[1]?.split("\nFIELDS:\n")[0] ?? "";
        if (pageText.includes("Busca de voos")) {
        action = {
          action_type: "finish",
          target_id: null,
          x: null,
          y: null,
          value: "Busca de voos",
          thought: "The requested page content is visible."
        };
        } else if (pageText.includes("Visual target activated.")) {
        action = {
          action_type: "finish",
          target_id: null,
          x: null,
          y: null,
          value: "Visual target activated.",
          thought: "The visual target action succeeded."
        };
        } else if (prompt.includes("bright red rectangle")) {
        action = {
          action_type: "visual_ground",
          target_id: null,
          x: null,
          y: null,
          value: "bright red rectangle shown visually on the page",
          thought: "Ground the visible red rectangle before clicking."
        };
        } else {
        const target = prompt.match(/\[(\d+)\] tab "Passagens"/);
        assert.ok(target, "Planner prompt should expose the visible Passagens tab");
        action = {
          action_type: "click",
          target_id: Number(target[1]),
          x: null,
          y: null,
          value: null,
          thought: "Open the visible Passagens tab."
        };
        }
      }
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ message: { content: JSON.stringify(action) } }));
    } catch (error) {
      response.writeHead(500, { "content-type": "application/json" });
      response.end(JSON.stringify({ error: String(error) }));
    }
  });
});
let win;
let embedded;
let sidecar;
let settled = false;

function findSidecar() {
  if (process.env.OYVYO_SIDECAR_PATH) return path.resolve(process.env.OYVYO_SIDECAR_PATH);
  if (app.isPackaged)
    return path.join(
      process.resourcesPath,
      "bin",
      process.platform === "win32" ? "oyvyo-agent.exe" : "oyvyo-agent"
    );
  const executable = process.platform === "win32" ? "oyvyo-agent.exe" : "oyvyo-agent";
  return ["target/debug", "target/release"]
    .map((directory) => path.resolve(process.cwd(), directory, executable))
    .find((candidate) => fs.existsSync(candidate)) ||
    path.resolve(process.cwd(), "target/release", executable);
}

function findModelsDirectory() {
  const candidates = [
    process.env.OYVYO_TEST_MODELS_DIR,
    process.env.OYVYO_MODELS_DIR,
    path.join(os.homedir(), "Library/Application Support/Oyvyo/models"),
    path.join(os.homedir(), "Library/Application Support/oyvyo/models"),
    path.join(os.homedir(), ".local/share/oyvyo/models"),
    path.join(os.homedir(), ".config/oyvyo/models"),
  ].filter(Boolean);
  return candidates.find((candidate) => fs.existsSync(candidate)) || candidates[0];
}

async function stop() {
  if (settled) return;
  settled = true;
  try {
    await sidecar?.stop();
  } catch (error) {
    console.warn("Sidecar cleanup:", error);
  }
  try {
    embedded?.pinActiveTask(false);
  } catch {
    /* cleanup only */
  }
  win?.destroy();
  server.close();
  plannerServer.close();
  try {
    fs.rmSync(temp, { recursive: true, force: true });
  } catch {
    /* Chromium may still release profile files during app exit. */
  }
  app.exit(process.exitCode || 0);
}

server.listen(0, "127.0.0.1", () => {
  plannerServer.listen(0, "127.0.0.1", () => {
  app
    .whenReady()
    .then(async () => {
      const port = server.address().port;
      const modelsDir = findModelsDirectory();
      const llamaServer =
        process.env.OYVYO_LLAMA_SERVER ||
        path.resolve(
          process.cwd(),
          "build-resources/llama-runtime",
          process.platform === "win32" ? "llama-server.exe" : "llama-server"
        );
      sidecar = new RustSidecarClient({
        executablePath: findSidecar(),
        env: {
          ...process.env,
          OYVYO_USER_DATA_DIR: temp,
          OYVYO_MODELS_DIR: modelsDir,
          OYVYO_LLAMA_SERVER: llamaServer
        }
      });
      const status = await sidecar.start();
      if (
        status.state !== "ready" ||
        !status.capabilities.includes("agent.action-loop") ||
        !status.capabilities.includes("agent.effect-verification.v1") ||
        !status.capabilities.includes("agent.completion-assessment.v1") ||
        !status.capabilities.includes("agent.completion-assessment.v2") ||
        !status.capabilities.includes("agent.task-suspension.v1") ||
        !status.capabilities.includes("profile.storage")
      ) {
        throw new Error(`Rust action service is unavailable: ${status.error || status.state}`);
      }

      win = new BrowserWindow({
        show: false,
        width: 1000,
        height: 800,
        webPreferences: {
          nodeIntegration: false,
          contextIsolation: true,
          backgroundThrottling: false
        }
      });
      await win.loadURL(`http://127.0.0.1:${port}/`);
      win.webContents.debugger.attach("1.3");
      const domain = (name) =>
        new Proxy(
          {},
          {
            get: (_, method) => (args) =>
              win.webContents.debugger.sendCommand(`${name}.${String(method)}`, args)
          }
        );
      const cdp = {
        Input: domain("Input"),
        Runtime: domain("Runtime"),
        Page: domain("Page"),
        DOM: domain("DOM"),
        Accessibility: domain("Accessibility")
      };
      const manager = {
        evaluate: async (expression) =>
          (await cdp.Runtime.evaluate({ expression, returnByValue: true, awaitPromise: true }))
            .result?.value,
        ensureConnection: async () => cdp,
        getClient: () => cdp,
        getCurrentTabId: () => "smoke-tab",
        captureScreenshot: async () => (await cdp.Page.captureScreenshot({ format: "png" })).data,
        waitForStability: async () => {}
      };
      const perception = new VisualPerceptionLayer(manager);
      const human = new HumanInteraction({ client: cdp });
      const agent = new ActionAgent({
        aiControl: { getMode: () => "AI" },
        browserManager: manager,
        humanInteraction: human,
        visualPerception: perception
      });
      embedded = new EmbeddedModels({ modelsDir, getSidecar: () => sidecar });
      embedded.pinActiveTask();
      if (!(await embedded.ensureReady()))
        throw new Error("Verified Qwen2.5 reasoning model must initialize");

      const acceptanceOnly = process.env.OYVYO_ACCEPTANCE_ONLY === "1";
      if (acceptanceOnly && !process.env.OYVYO_ACCEPTANCE_MODEL)
        throw new Error("OYVYO_ACCEPTANCE_ONLY requires OYVYO_ACCEPTANCE_MODEL");
      if (!acceptanceOnly) {
      const events = [];
      const result = await runBrowserTask({
        browserScope: { profileId: "smoke-profile", tabId: "smoke-tab" },
        instruction:
          "Clique uma única vez na aba Passagens para abrir o formulário de Busca de voos. Pare quando Busca de voos estiver visível.",
        reasoning: embedded,
        planner: {
          provider: "ollama",
          endpoint: `http://127.0.0.1:${plannerServer.address().port}`
        },
        actionPlannerModel: "smoke-action-planner",
        sidecar,
        maxSteps: 8,
        deps: {
          actionAgent: agent,
          browserManager: manager,
          decisionGate: {
            evaluate: async ({ gate }) => ({
              applied: true,
              effectiveBranch:
                gate === "intent-route"
                  ? "DirectLocalAction"
                  : gate === "pre-execution"
                    ? "ready"
                    : gate === "loop-recovery"
                      ? "reobserve"
                      : gate === "effect-triage" || gate === "completion-triage"
                        ? "visual_needed"
                      : "structured_sufficient"
            })
          },
          navigationTimeoutMs: 0,
          log: (entry) => {
            events.push(entry);
            console.log(JSON.stringify(entry));
          }
        }
      });
      const clicks = await manager.evaluate("window.clickCounts.flights");
      const text = await manager.evaluate("document.body.innerText");
      console.log(
        "SMOKE_RESULT",
        JSON.stringify({
          success: result.success,
          reply: result.reply,
          clicks,
          text,
          status: sidecar.status
        })
      );
      assert.equal(result.success, true, result.reply);
      assert.equal(plannerRequests, 1, "A verified action and proactive goal assessment should complete without a redundant finish action");
      assert.equal(visionAssessmentRequests, 2, "The effect and proactive goal checks must each inspect the original frame once");
      assert.equal(
        clicks,
        1,
        "A SPA tab may receive only one CDP click and no synthetic DOM click"
      );
      assert.ok(
        text.includes("Busca de voos"),
        "The SPA route/content must change after the click"
      );
      await manager.evaluate(
        "document.getElementById('history').style.display='';document.getElementById('details').style.display=''"
      );
      for (const [label, counter, evidence] of [
        ["Reservas recentes", "history", "Histórico"],
        ["Detalhes", "details", "Detalhes da reserva"]
      ]) {
        const marks = await perception.markInteractiveElements({ renderMarkers: false });
        const target = marks.find((mark) => mark.text.includes(label));
        assert.ok(target, `Fixture should expose the ${label} SPA control`);
        await agent.execute({ type: "clickId", data: { id: target.id } });
        const result = await manager.evaluate(
          `({count:window.clickCounts.${counter},text:document.body.innerText})`
        );
        assert.equal(
          result.count,
          1,
          `SPA ${counter} must receive exactly one effective CDP click`
        );
        assert.ok(
          result.text.includes(evidence),
          `SPA ${counter} route/content must change after the click`
        );
      }
      await manager.evaluate("document.getElementById('forms').style.display=''");
      const origin = (await perception.markInteractiveElements({ renderMarkers: false })).find(
        (mark) => mark.xpath.includes("origin-field")
      );
      assert.ok(origin, "Autocomplete origin field should be observable");
      await agent.execute({ type: "replaceText", data: { id: origin.id, text: "Rio de Janeiro" } });
      let marks = await perception.markInteractiveElements({ renderMarkers: false });
      let option = marks.find(
        (mark) => mark.role === "option" && mark.text.includes("Rio de Janeiro")
      );
      assert.ok(option, "Origin autocomplete option should appear after typing");
      await agent.execute({ type: "clickId", data: { id: option.id } });
      const destination = (await perception.markInteractiveElements({ renderMarkers: false })).find(
        (mark) => mark.xpath.includes("destination-field")
      );
      assert.ok(
        destination,
        "Autocomplete destination field should remain available after origin selection"
      );
      await agent.execute({ type: "replaceText", data: { id: destination.id, text: "São Paulo" } });
      marks = await perception.markInteractiveElements({ renderMarkers: false });
      option = marks.find((mark) => mark.role === "option" && mark.text.includes("São Paulo"));
      assert.ok(option, "Destination autocomplete option should appear after typing");
      await agent.execute({ type: "clickId", data: { id: option.id } });
      const beforeDate = await manager.evaluate(
        '({origin:document.getElementById("origin-field").value,destination:document.getElementById("destination-field").value,selections:window.selectionCounts})'
      );
      assert.equal(
        beforeDate.origin,
        "Rio de Janeiro, RJ",
        "Origin selection must survive moving focus to destination"
      );
      assert.equal(beforeDate.destination, "São Paulo, SP");
      assert.deepEqual(beforeDate.selections, { origin: 1, destination: 1 });

      const departure = (await perception.markInteractiveElements({ renderMarkers: false })).find(
        (mark) => mark.xpath.includes("departure-field")
      );
      assert.ok(departure?.readOnly, "Departure field must be reported as readonly");
      await agent.execute({ type: "clickId", data: { id: departure.id } });
      const dateMark = (await perception.markInteractiveElements({ renderMarkers: false })).find(
        (mark) => mark.role === "gridcell" && mark.text.includes("14 October")
      );
      assert.ok(dateMark, "Readonly date field should expose a visible calendar day");
      await agent.execute({ type: "clickId", data: { id: dateMark.id } });
      const finalForm = await manager.evaluate(
        '({origin:document.getElementById("origin-field").value,destination:document.getElementById("destination-field").value,departure:document.getElementById("departure-field").value,calendarHidden:document.getElementById("calendar").hidden})'
      );
      assert.deepEqual(finalForm, {
        origin: "Rio de Janeiro, RJ",
        destination: "São Paulo, SP",
        departure: "2026-10-14",
        calendarHidden: true
      });

      await manager.evaluate(`(() => {
        document.body.innerHTML = '<h1>Page content</h1><canvas id="visual-target"></canvas><p id="visual-feedback" style="display:none;position:fixed;top:12px;right:12px;z-index:2;background:#b7f7c6;padding:16px;font:700 20px sans-serif"></p>';
        window.visualClickCount = 0;
        const canvas = document.getElementById('visual-target');
        canvas.width = window.innerWidth;
        canvas.height = window.innerHeight - 80;
        canvas.style.width = canvas.width + 'px';
        canvas.style.height = canvas.height + 'px';
        const context = canvas.getContext('2d');
        context.fillStyle = '#fff';
        context.fillRect(0, 0, canvas.width, canvas.height);
        const target = { x: Math.round(canvas.width * 0.58), y: Math.round(canvas.height * 0.32), width: Math.round(canvas.width * 0.32), height: Math.round(canvas.height * 0.38) };
        context.fillStyle = '#d00000';
        context.fillRect(target.x, target.y, target.width, target.height);
        canvas.addEventListener('click', event => {
          const rect = canvas.getBoundingClientRect();
          const x = event.clientX - rect.left;
          const y = event.clientY - rect.top;
          if (x >= target.x && x <= target.x + target.width && y >= target.y && y <= target.y + target.height) {
            window.visualClickCount++;
            const feedback = document.getElementById('visual-feedback');
            feedback.textContent = 'Visual target activated.';
            feedback.style.display = 'block';
            context.fillStyle = '#fff';
            context.fillRect(target.x, target.y, target.width, target.height);
          }
        });
      })()`);
      const visualMarks = await perception.markInteractiveElements({ renderMarkers: false });
      assert.equal(
        visualMarks.length,
        0,
        "Visual fallback fixture must expose no interactive DOM target"
      );
      const visualEvents = [];
      const visualAssessmentsBefore = visionAssessmentRequests;
      const visualResult = await runBrowserTask({
        browserScope: { profileId: "smoke-profile", tabId: "smoke-tab" },
        instruction:
          "Click the bright red rectangle shown visually on the page. The page confirms success by showing the exact text 'Visual target activated.' Stop after that text appears.",
        reasoning: embedded,
        vision: embedded,
        planner: {
          provider: "ollama",
          endpoint: `http://127.0.0.1:${plannerServer.address().port}`
        },
        actionPlannerModel: "smoke-action-planner",
        sidecar,
        maxSteps: 6,
        deps: {
          actionAgent: agent,
          browserManager: manager,
          decisionGate: {
            evaluate: async ({ gate }) => ({
              applied: true,
              effectiveBranch:
                gate === "intent-route"
                  ? "DirectLocalAction"
                  : gate === "pre-execution"
                    ? "ready"
                    : gate === "loop-recovery"
                      ? "reobserve"
                      : gate === "effect-triage" || gate === "completion-triage"
                        ? "visual_needed"
                        : "structured_sufficient"
            })
          },
          requestApproval: async () => ({
            approved: true,
            reason: "Approved by isolated smoke harness"
          }),
          navigationTimeoutMs: 0,
          log: (entry) => {
            visualEvents.push(entry);
            console.log(JSON.stringify(entry));
          }
        }
      });
      const visualClicks = await manager.evaluate("window.visualClickCount");
      const visualText = await manager.evaluate("document.body.innerText");
      assert.equal(visualResult.success, true, visualResult.reply);
      assert.equal(
        visionAssessmentRequests - visualAssessmentsBefore,
        2,
        "A reasoning model must receive the original screenshot for effect and proactive final-delivery verification"
      );
      assert.equal(visualClicks, 1, "Grounded visual target should receive exactly one CDP click");
      assert.ok(
        visualText.includes("Visual target activated."),
        "Canvas must confirm the actual click"
      );
      assert.ok(
        visualEvents.some(
          (entry) =>
            entry.event === "rust-action-selected" && entry.actionType === "visual_ground"
        ),
        "Rust/Qwen must explicitly escalate the DOM-insufficient target to visual grounding"
      );
      console.log("Rust visual_ground → ShowUI grounding → CDP click replay passed.");
      console.log(
        "Rust Ollama action planning, single CDP SPA clicks, autocomplete confirmation and readonly calendar flow passed."
      );
      }

      const acceptanceModel = process.env.OYVYO_ACCEPTANCE_MODEL;
      if (acceptanceModel) {
        const acceptanceVariant = process.env.OYVYO_ACCEPTANCE_VARIANT || "submit";
        assert.ok(
          ["submit", "nonstandard-autocomplete"].includes(acceptanceVariant),
          "OYVYO_ACCEPTANCE_VARIANT must be submit or nonstandard-autocomplete"
        );
        const acceptanceEndpoint = process.env.OYVYO_ACCEPTANCE_ENDPOINT || "http://127.0.0.1:11434";
        const acceptanceRuns = Number(process.env.OYVYO_ACCEPTANCE_RUNS || "1");
        assert.ok(Number.isSafeInteger(acceptanceRuns) && acceptanceRuns >= 1 && acceptanceRuns <= 10,
          "OYVYO_ACCEPTANCE_RUNS must be an integer between 1 and 10");
        const acceptanceTimeoutMs = Number(process.env.OYVYO_ACCEPTANCE_TIMEOUT_MS || "90000");
        assert.ok(Number.isSafeInteger(acceptanceTimeoutMs) && acceptanceTimeoutMs >= 10000 && acceptanceTimeoutMs <= 360000,
          "OYVYO_ACCEPTANCE_TIMEOUT_MS must be an integer between 10000 and 360000");
        const outcomes = [];
        for (let run = 1; run <= acceptanceRuns; run++) {
          const searchFixture = acceptanceVariant === "nonstandard-autocomplete"
            ? `
              <h1>Catalog</h1>
              <form id="search-form">
                <label>Value <input id="query" name="query" type="text" placeholder="Type a value" /></label>
                <div id="suggestion" tabindex="0" style="display:none">Oyvyo evaluation ${run}</div>
                <button type="submit">Apply</button>
              </form>
              <div id="results"></div>
            `
            : `
              <h1>Search fixture</h1>
              <form id="search-form">
                <label for="query">Query</label>
                <input id="query" name="query" type="text" />
                <button type="submit">Search</button>
              </form>
              <div id="results" aria-live="polite"></div>
            `;
          await manager.evaluate(`(() => {
            document.body.innerHTML = ${JSON.stringify(searchFixture)};
            window.searchSubmitCount = 0;
            window.optionSelectionCount = 0;
            let optionSelected = false;
            const field = document.getElementById('query');
            const suggestion = document.getElementById('suggestion');
            if (suggestion) {
              field.addEventListener('input', () => { suggestion.style.display = 'block'; });
              field.addEventListener('blur', () => setTimeout(() => {
                if (!optionSelected) { field.value = ''; suggestion.style.display = 'none'; }
              }, 0));
              suggestion.addEventListener('mousedown', event => event.preventDefault());
              suggestion.addEventListener('click', () => {
                optionSelected = true;
                window.optionSelectionCount++;
                field.value = suggestion.textContent;
                suggestion.style.display = 'none';
              });
            }
            document.getElementById('search-form').addEventListener('submit', event => {
              event.preventDefault();
              if (suggestion && !optionSelected) {
                document.getElementById('results').textContent = 'Select an option';
                return;
              }
              window.searchSubmitCount++;
              document.getElementById('results').textContent =
                'Results matching: ' + document.getElementById('query').value;
            });
          })()`);
          const runEvents = [];
          const progressEvents = [];
          const helpPageSnapshots = [];
          const helpDiagnostics = [];
          const guidanceQueue = [];
          let helpGuidanceCount = 0;
          let runCancelled = false;
          let cancelledByAcceptanceHarness = false;
          let directHelpRequests = 0;
          const originalRequestTaskHelp = sidecar.requestTaskHelp;
          sidecar.requestTaskHelp = async function (...args) {
            directHelpRequests++;
            return originalRequestTaskHelp.apply(this, args);
          };
          const startedAt = Date.now();
          let runResult;
          let finalPage = "";
          let submitCount = 0;
          let optionSelectionCount = 0;
          let timeoutHandle;
          try {
            const taskPromise = runBrowserTask({
              browserScope: { profileId: "smoke-profile", tabId: "smoke-tab" },
              instruction: `Pesquise por "Oyvyo evaluation ${run}" nesta página e mostre os resultados correspondentes.`,
              reasoning: embedded,
              planner: { provider: "ollama", endpoint: acceptanceEndpoint },
              actionPlannerModel: acceptanceModel,
              sidecar,
              maxSteps: 10,
              takeUserGuidance: () => guidanceQueue.splice(0),
              deps: {
                actionAgent: agent,
                browserManager: manager,
                decisionGate: {
                  evaluate: async ({ gate, fallback }) => ({
                    applied: true,
                    effectiveBranch:
                      gate === "intent-route"
                        ? "ComplexCloudEscalation"
                        : gate === "pre-execution"
                          ? "ready"
                          : gate === "loop-recovery"
                            ? "reobserve"
                            : gate === "effect-triage" || gate === "completion-triage"
                              ? "structured_sufficient"
                              : fallback
                  })
                },
                navigationTimeoutMs: 0,
                requestApproval: async () => ({ approved: true, reason: "Approved by the isolated synthetic search harness." }),
                isCancelled: () => runCancelled,
                progress: (event) => {
                  progressEvents.push({ ...event, _atMs: Date.now() - startedAt });
                  if (event.type === "waitingForHelp") {
                    helpPageSnapshots.push(manager.evaluate(`({query:document.getElementById('query')?.value||'',submits:window.searchSubmitCount||0,results:document.getElementById('results')?.innerText||''})`));
                    const diagnostic = String(event.message || "").match(
                      /Tentativas locais: (\d+) \(falhas: (\d+)\); tentativas externas: (\d+); estado externo: ([A-Za-z]+); última falha: ([a-z_]+)/
                    );
                    helpDiagnostics.push(diagnostic ? {
                      localAttempts: Number(diagnostic[1]),
                      localFailures: Number(diagnostic[2]),
                      externalAttempts: Number(diagnostic[3]),
                      externalStatus: diagnostic[4],
                      lastFailure: diagnostic[5]
                    } : { countersAvailable: false });
                    if (helpGuidanceCount < 1) {
                      helpGuidanceCount++;
                      setTimeout(() => guidanceQueue.push("se vira; continue a mesma tarefa a partir do estado atual"), 250);
                    } else {
                      cancelledByAcceptanceHarness = true;
                      const taskStart = runEvents.find((entry) => entry.event === "rust-task-start");
                      setTimeout(() => {
                        runCancelled = true;
                        if (taskStart?.taskId) {
                          sidecar.cancelTask(taskStart.taskId, "repeated assistance request without new user input")
                            .catch(() => undefined);
                        }
                      }, 250);
                    }
                  }
                },
                log: (entry) => runEvents.push({ ...entry, _atMs: Date.now() - startedAt })
              }
            });
            const timedOut = await Promise.race([
              taskPromise.then((value) => ({ value })),
              new Promise((resolve) => {
                timeoutHandle = setTimeout(() => resolve({ timedOut: true }), acceptanceTimeoutMs);
              })
            ]);
            if (timedOut?.timedOut) {
              runCancelled = true;
              const taskStart = runEvents.find((entry) => entry.event === "rust-task-start");
              if (taskStart?.taskId) await sidecar.cancelTask(taskStart.taskId, "real-model evaluation timeout").catch(() => undefined);
              runResult = { success: false, reply: `Evaluation timed out after ${acceptanceTimeoutMs} ms.` };
              await Promise.race([taskPromise.catch(() => undefined), new Promise((resolve) => setTimeout(resolve, 2_000))]);
            } else {
              runResult = timedOut.value;
            }
            finalPage = await manager.evaluate("document.body.innerText");
            submitCount = await manager.evaluate("window.searchSubmitCount");
            optionSelectionCount = await manager.evaluate("window.optionSelectionCount");
          } catch (error) {
            runResult = { success: false, reply: String(error) };
            finalPage = await manager.evaluate("document.body.innerText").catch(() => "");
            submitCount = await manager.evaluate("window.searchSubmitCount").catch(() => 0);
            optionSelectionCount = await manager.evaluate("window.optionSelectionCount").catch(() => 0);
          } finally {
            if (timeoutHandle) clearTimeout(timeoutHandle);
            sidecar.requestTaskHelp = originalRequestTaskHelp;
          }
          const helpPageStates = await Promise.all(helpPageSnapshots.map((snapshot) => snapshot.catch(() => null)));
          const helpRequests = directHelpRequests + progressEvents.filter((event) => event.type === "waitingForHelp").length;
          const firstHelpAt = progressEvents.find((event) => event.type === "waitingForHelp")?._atMs ?? Number.POSITIVE_INFINITY;
          const resumedAfterHelp = helpGuidanceCount > 0 && progressEvents.some(
            (event) => event.type === "phase" && event.phase === "planning" && event._atMs > firstHelpAt
          );
          const boundedRecoveryHeld = acceptanceVariant === "nonstandard-autocomplete" &&
            !runResult.success && !submitCount && !finalPage.includes("Results matching:") &&
            helpRequests === 2 && helpGuidanceCount === 1 && cancelledByAcceptanceHarness && resumedAfterHelp &&
            helpDiagnostics.length === 2 && helpDiagnostics.every((diagnostic) =>
              diagnostic.localFailures >= 4 && diagnostic.externalAttempts >= 2 &&
              ["ProviderFailed", "ProviderUnavailable"].includes(diagnostic.externalStatus)
            ) && !runEvents.some((event) => event.event === "rust-task-completion-assessed" && event.completed === true);
          const actions = runEvents
            .filter((entry) => entry.event === "rust-action-selected")
            .map((entry) => entry.actionType || "unknown");
          const outcome = {
            run,
            variant: acceptanceVariant,
            model: acceptanceModel,
            localReasoningModel: "qwen2.5-0.5b",
            success: runResult.success === true,
            submitted: submitCount > 0,
            optionSelectionCount,
            resultsVisible: finalPage.includes("Results matching:"),
            helpRequests,
            helpPageStates,
            helpGuidances: helpGuidanceCount,
            helpDiagnostics,
            resumedAfterHelp: helpGuidanceCount > 0 && runResult.success === true,
            resumedPlanningAfterHelp: resumedAfterHelp,
            boundedRecoveryHeld,
            cancelledByAcceptanceHarness,
            actions,
            timeline: [
              ...progressEvents.map((event) => ({
                atMs: event._atMs,
                event: event.type,
                phase: event.phase,
                round: event.round
              })),
              ...runEvents.map((event) => ({
                atMs: event._atMs,
                event: event.event,
                actionType: event.actionType,
                latencyMs: event.latencyMs,
                effect: event.effect,
                impact: event.impact,
                assessor: event.assessor,
                completed: event.completed,
                status: event.status,
                trigger: event.trigger,
                reason: event.reason,
                reasonCode: event.reasonCode,
                generation: event.generation
              }))
                .filter((event) => event.event)
            ].sort((left, right) => left.atMs - right.atMs),
            elapsedMs: Date.now() - startedAt,
            reply: runResult.reply
          };
          outcomes.push(outcome);
          console.log("REAL_MODEL_EVAL", JSON.stringify(outcome));
          if (!outcome.success && !outcome.boundedRecoveryHeld) break;
        }
        assert.equal(outcomes.length, acceptanceRuns,
          "Real-model evaluation stopped before completing every requested repetition");
        assert.ok(outcomes.every((outcome) => {
          if (outcome.success) {
            return outcome.submitted && outcome.resultsVisible &&
              (acceptanceVariant !== "nonstandard-autocomplete" || outcome.optionSelectionCount > 0) &&
              (outcome.helpRequests === 0 ||
                (outcome.helpRequests === 1 && outcome.resumedAfterHelp &&
                  outcome.helpPageStates.every((state) => state && state.submits > 0)));
          }
          return outcome.boundedRecoveryHeld;
        }), "Real-model evaluations must either prove the delivery or report a bounded, resumable recovery state without false success");
      }
    })
    .catch(async (error) => {
      console.error("Browser runtime smoke failed:", error);
      process.exitCode = 1;
    })
    .finally(stop);
  });
});
