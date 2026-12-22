const fs = require("fs");
const path = require("path");

const root = path.join(__dirname);

const apiPath = path.join(root, "src", "engines", "pipecat", "agent-api.js");
let api = fs.readFileSync(apiPath, "utf8");
if (!api.includes("disconnectVoice")) {
  api = api.replace(
    "  dispose() {",
    "  async disconnectVoice() {\n    this._connectGen += 1;\n    await this.voice.disconnect();\n  }\n\n  dispose() {"
  );
  fs.writeFileSync(apiPath, api);
  console.log("patched agent-api.js");
} else {
  console.log("agent-api already patched");
}

const acPath = path.join(root, "src", "engines", "pipecat", "AgentConsole.jsx");
let ac = fs.readFileSync(acPath, "utf8");
const oldConnect = `  useEffect(() => {\n    agentAPI.connect(persona.id);\n  }, [persona.id]);`;
const newConnect = `  useEffect(() => {\n    agentAPI.connect(persona.id);\n    return () => {\n      void agentAPI.disconnectVoice();\n    };\n  }, [persona.id]);`;
if (ac.includes(oldConnect)) {
  ac = ac.replace(oldConnect, newConnect);
}
const oldCleanup = `    return () => {\n      offs.forEach((off) => off());\n      agentAPI.dispose();\n    };`;
const newCleanup = `    return () => {\n      offs.forEach((off) => off());\n    };\n  }, []);\n\n  useEffect(() => {\n    return () => agentAPI.dispose();`;
if (ac.includes(oldCleanup)) {
  ac = ac.replace(oldCleanup, newCleanup);
}
fs.writeFileSync(acPath, ac);
console.log("patched AgentConsole.jsx");
