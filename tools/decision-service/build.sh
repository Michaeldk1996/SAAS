#!/bin/bash
# Assemble an isolated Firebase codebase from the same sources shipped to the dashboard.
set -euo pipefail
cd "$(dirname "$0")/../.."
out="${1:?output directory required}"
mkdir -p "$out/service"
cp tools/decision-service/{index,calculations}.js functions/permissions.js picks-core.js devig.js "$out/service/"
node --input-type=module -e "import {verdictModule} from './tools/product-rules.mjs'; process.stdout.write(verdictModule())" > "$out/service/verdict.js"
node -e "let p=require('./functions/package.json');console.log(JSON.stringify({name:'stennisfy-rules',private:true,engines:p.engines,main:'index.js',dependencies:p.dependencies}))" > "$out/service/package.json"
echo '{"functions":{"source":"service","codebase":"decisions","runtime":"nodejs22"}}' > "$out/firebase.json"
