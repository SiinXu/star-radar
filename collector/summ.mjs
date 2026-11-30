// Deterministic (no AI) one-liner + "who it's for" in 10 locales, built from keywords found in the
// repo's own description, topics and README. Same input -> same output; no model calls.
export const LOCS = ['zh-cn', 'zh-tw', 'en', 'ja', 'ko', 'ms', 'vi', 'fr', 'es', 'de'];
const D = (zc, zt, en, ja, ko, ms, vi, fr, es, de) => ({ 'zh-cn': zc, 'zh-tw': zt, en, ja, ko, ms, vi, fr, es, de });

export const AI_RE = /\b(ai|llms?|gpt|agents?|agentic|mcp|rag|claude|gemini|openai|anthropic|llama|qwen|deepseek|mistral|diffusion|transformers?|embeddings?|inference|fine-?tun\w*|prompts?|chatbot|copilot|codex|ml|machine[- ]learning|deep[- ]learning|neural|whisper|tts|speech[- ]to[- ]text|multimodal|vllm|ollama|langchain|nlp|reasoning|stable[- ]diffusion|comfyui|lora|vector database|large language model|generative)\b/i;

const CAT_RULES = [
  ['coding', /\b(claude[- ]code|codex|coding (agent|assistant)|code (generation|review|assistant)|cursor|copilot|vibe[- ]coding|ide|developer tool|gemini cli|opencode|software engineering agent)\b/i],
  ['rag', /\b(rag|retrieval|knowledge (base|graph)|vector (db|database|store)|embeddings?|semantic search|memory layer|long[- ]term memory|ai search|deep research)\b/i],
  ['multimodal', /\b(tts|text[- ]to[- ]speech|speech|voice|asr|whisper|audio|image generation|text[- ]to[- ]image|video|diffusion|vision|ocr|comfyui|avatar|music)\b/i],
  ['infra', /\b(inference|serving|vllm|llama\.cpp|quantiz\w*|fine[- ]?tun\w*|training|gpu|cuda|kernel|benchmark|evaluation|evals?|observability|gateway|mcp server|deployment|distributed)\b/i],
  ['agents', /\b(agents?|agentic|multi[- ]agent|autonomous|skills?|workflow automation|browser (agent|automation)|computer use)\b/i],
  ['llm', /\b(llms?|large language models?|chat(bot|gpt)?|gpt|prompts?|qwen|llama|deepseek|mistral|gemini|language model|tokeni[sz]er|transformer)\b/i],
];
const KIND_RULES = [
  ['list', /\b(awesome|curated list|list of|collection of (resources|papers|tools))\b/i],
  ['course', /\b(tutorial|course|lessons?|from scratch|step[- ]by[- ]step|learn(ing)? path|handbook|book|guide)\b/i],
  ['model', /\b(model weights|checkpoints?|open[- ]weights?|pretrained model|our model|foundation model)\b/i],
  ['skills', /\b(skills? (bundle|collection|library|pack)|agent skills|slash commands|plugins? for claude)\b/i],
  ['server', /\bmcp server\b/i],
  ['framework', /\bframework\b/i],
  ['library', /\b(library|sdk|package|toolkit)\b/i],
  ['app', /\b(desktop app|app|application|client|platform|web ?ui|dashboard|studio)\b/i],
  ['cli', /\b(cli|command[- ]line|terminal)\b/i],
];
const FEAT_RULES = [
  ['mcp', /\b(mcp|model context protocol)\b/i],
  ['local', /\b(local(ly)?|offline|on[- ]device|ollama|llama\.cpp|runs on your (own )?(machine|computer))\b/i],
  ['selfhost', /\bself[- ]?host(ed|able|ing)?\b/i],
  ['cli', /\b(cli|command[- ]line|terminal)\b/i],
  ['multiagent', /\bmulti[- ]agents?\b/i],
  ['browser', /\b(browser (automation|agent|use)|playwright|puppeteer|web automation)\b/i],
  ['codingagents', /\b(claude[- ]code|codex|cursor|gemini cli|opencode)\b/i],
  ['memory', /\b(memory|long[- ]term context)\b/i],
  ['voice', /\b(voice|speech|tts|asr)\b/i],
  ['image', /\b(image generation|text[- ]to[- ]image|image editing)\b/i],
  ['video', /\bvideo\b/i],
  ['security', /\b(security|red[- ]team|vulnerabilit\w+|pentest\w*|bug bounty|jailbreak)\b/i],
  ['finetune', /\b(fine[- ]?tun\w*|lora|rlhf|grpo)\b/i],
  ['openai', /\bopenai[- ]compatible\b/i],
];

const CAT_PHRASE = {
  agents: { 'zh-cn': 'AI 智能体', 'zh-tw': 'AI 代理', en: 'AI agent', ja: 'AI エージェント向け', ko: 'AI 에이전트', ms: 'untuk ejen AI', vi: 'cho tác tử AI', fr: 'pour agents IA', es: 'para agentes de IA', de: 'für KI-Agenten' },
  llm: { 'zh-cn': '大模型', 'zh-tw': '大型語言模型', en: 'LLM', ja: 'LLM 向け', ko: 'LLM', ms: 'untuk LLM', vi: 'cho mô hình ngôn ngữ lớn', fr: 'autour des LLM', es: 'para LLM', de: 'für LLMs' },
  coding: { 'zh-cn': 'AI 编程', 'zh-tw': 'AI 程式開發', en: 'AI coding', ja: 'AI コーディング向け', ko: 'AI 코딩', ms: 'untuk pengekodan AI', vi: 'cho lập trình bằng AI', fr: 'de code assisté par IA', es: 'de programación con IA', de: 'für KI-gestütztes Programmieren' },
  rag: { 'zh-cn': 'RAG 与知识库', 'zh-tw': 'RAG 與知識庫', en: 'RAG and knowledge', ja: 'RAG・ナレッジ向け', ko: 'RAG·지식 베이스', ms: 'untuk RAG dan pengetahuan', vi: 'cho RAG và tri thức', fr: 'de RAG et de connaissances', es: 'de RAG y conocimiento', de: 'für RAG und Wissen' },
  multimodal: { 'zh-cn': 'AI 语音与视觉', 'zh-tw': 'AI 語音與視覺', en: 'AI voice and vision', ja: '音声・画像 AI 向け', ko: 'AI 음성·비전', ms: 'untuk AI suara dan visual', vi: 'cho AI giọng nói và hình ảnh', fr: 'IA voix et image', es: 'de IA de voz e imagen', de: 'für KI-Sprache und -Bild' },
  infra: { 'zh-cn': 'AI 基础设施', 'zh-tw': 'AI 基礎設施', en: 'AI infrastructure', ja: 'AI インフラ向け', ko: 'AI 인프라', ms: 'untuk infrastruktur AI', vi: 'cho hạ tầng AI', fr: "d'infrastructure IA", es: 'de infraestructura de IA', de: 'für KI-Infrastruktur' },
  other: { 'zh-cn': 'AI', 'zh-tw': 'AI', en: 'AI', ja: 'AI', ko: 'AI', ms: 'AI', vi: 'AI', fr: 'IA', es: 'de IA', de: 'für KI' },
};
const KIND = {
  list: D('资源清单', '資源清單', 'resource list', 'リソース集', '자료 모음', 'senarai sumber', 'danh sách tài nguyên', 'liste de ressources', 'lista de recursos', 'Ressourcenliste'),
  course: D('教程', '教學', 'tutorial', 'チュートリアル', '튜토리얼', 'tutorial', 'hướng dẫn', 'tutoriel', 'tutorial', 'Tutorial'),
  model: D('开源模型', '開源模型', 'open model', 'オープンモデル', '오픈 모델', 'model terbuka', 'mô hình mở', 'modèle ouvert', 'modelo abierto', 'offenes Modell'),
  skills: D('技能包', '技能包', 'skill pack', 'スキル集', '스킬 모음', 'pek kemahiran', 'bộ kỹ năng', 'pack de compétences', 'paquete de habilidades', 'Skill-Paket'),
  server: D('MCP 服务器', 'MCP 伺服器', 'MCP server', 'MCP サーバー', 'MCP 서버', 'pelayan MCP', 'máy chủ MCP', 'serveur MCP', 'servidor MCP', 'MCP-Server'),
  framework: D('框架', '框架', 'framework', 'フレームワーク', '프레임워크', 'rangka kerja', 'framework', 'framework', 'framework', 'Framework'),
  library: D('开发库', '開發函式庫', 'library', 'ライブラリ', '라이브러리', 'pustaka', 'thư viện', 'bibliothèque', 'biblioteca', 'Bibliothek'),
  app: D('应用', '應用程式', 'app', 'アプリ', '앱', 'aplikasi', 'ứng dụng', 'application', 'aplicación', 'App'),
  cli: D('命令行工具', '命令列工具', 'command-line tool', 'コマンドラインツール', '명령줄 도구', 'alat baris perintah', 'công cụ dòng lệnh', 'outil en ligne de commande', 'herramienta de línea de comandos', 'Kommandozeilen-Tool'),
  project: D('开源项目', '開源專案', 'open-source project', 'オープンソースプロジェクト', '오픈소스 프로젝트', 'projek sumber terbuka', 'dự án mã nguồn mở', 'projet open source', 'proyecto de código abierto', 'Open-Source-Projekt'),
};
const FEAT = {
  mcp: D('支持 MCP', '支援 MCP', 'MCP support', 'MCP 対応', 'MCP 지원', 'sokongan MCP', 'hỗ trợ MCP', 'compatible MCP', 'compatible con MCP', 'MCP-Unterstützung'),
  local: D('可本地运行', '可在本機執行', 'runs locally', 'ローカルで動作', '로컬 실행', 'boleh dijalankan secara lokal', 'chạy cục bộ', 'fonctionne en local', 'funciona en local', 'läuft lokal'),
  selfhost: D('可自托管', '可自行架設', 'self-hostable', 'セルフホスト可能', '셀프 호스팅 가능', 'boleh dihos sendiri', 'tự lưu trữ được', 'auto-hébergeable', 'autoalojable', 'selbst hostbar'),
  cli: D('命令行', '命令列', 'CLI', 'CLI', 'CLI', 'CLI', 'CLI', 'CLI', 'CLI', 'CLI'),
  multiagent: D('多智能体协作', '多代理協作', 'multi-agent', 'マルチエージェント', '멀티 에이전트', 'pelbagai ejen', 'đa tác tử', 'multi-agents', 'multiagente', 'Multi-Agent'),
  browser: D('浏览器自动化', '瀏覽器自動化', 'browser automation', 'ブラウザ自動化', '브라우저 자동화', 'automasi pelayar', 'tự động hóa trình duyệt', 'automatisation du navigateur', 'automatización del navegador', 'Browser-Automatisierung'),
  codingagents: D('适配 Claude Code 等编程智能体', '適用 Claude Code 等程式代理', 'works with coding agents like Claude Code', 'Claude Code などのコーディングエージェントに対応', 'Claude Code 같은 코딩 에이전트와 연동', 'serasi dengan ejen pengekodan seperti Claude Code', 'dùng với tác tử lập trình như Claude Code', 'pour agents de code comme Claude Code', 'para agentes de código como Claude Code', 'für Coding-Agenten wie Claude Code'),
  memory: D('长期记忆', '長期記憶', 'long-term memory', '長期記憶', '장기 메모리', 'memori jangka panjang', 'bộ nhớ dài hạn', 'mémoire à long terme', 'memoria a largo plazo', 'Langzeitgedächtnis'),
  voice: D('语音', '語音', 'voice', '音声', '음성', 'suara', 'giọng nói', 'voix', 'voz', 'Sprache'),
  image: D('图像生成', '圖像生成', 'image generation', '画像生成', '이미지 생성', 'penjanaan imej', 'tạo ảnh', "génération d'images", 'generación de imágenes', 'Bildgenerierung'),
  video: D('视频', '影片', 'video', '動画', '비디오', 'video', 'video', 'vidéo', 'vídeo', 'Video'),
  security: D('安全研究', '資安研究', 'security research', 'セキュリティ研究', '보안 연구', 'penyelidikan keselamatan', 'nghiên cứu bảo mật', 'recherche en sécurité', 'investigación de seguridad', 'Sicherheitsforschung'),
  finetune: D('模型微调', '模型微調', 'fine-tuning', 'ファインチューニング', '파인튜닝', 'penalaan halus', 'tinh chỉnh mô hình', 'fine-tuning', 'ajuste fino', 'Fine-Tuning'),
  openai: D('兼容 OpenAI 接口', '相容 OpenAI 介面', 'OpenAI-compatible API', 'OpenAI 互換 API', 'OpenAI 호환 API', 'API serasi OpenAI', 'API tương thích OpenAI', 'API compatible OpenAI', 'API compatible con OpenAI', 'OpenAI-kompatible API'),
};
const WHO = {
  agents: D('想搭建或扩展 AI 智能体的开发者', '想打造或擴充 AI 代理的開發者', 'Developers building or extending AI agents', 'AI エージェントを作る・拡張する開発者', 'AI 에이전트를 만들거나 확장하는 개발자', 'Pembangun yang membina atau memperluas ejen AI', 'Lập trình viên xây dựng hoặc mở rộng tác tử AI', 'Développeurs qui créent ou étendent des agents IA', 'Desarrolladores que crean o amplían agentes de IA', 'Entwickler, die KI-Agenten bauen oder erweitern'),
  llm: D('想在产品里用上大模型的开发者', '想在產品中導入大型語言模型的開發者', 'Developers putting LLMs into their products', 'LLM をプロダクトに組み込みたい開発者', 'LLM 을 제품에 넣으려는 개발자', 'Pembangun yang memasukkan LLM ke dalam produk', 'Lập trình viên muốn đưa LLM vào sản phẩm', 'Développeurs qui intègrent des LLM à leurs produits', 'Desarrolladores que integran LLM en sus productos', 'Entwickler, die LLMs in Produkte einbauen'),
  coding: D('用 AI 写代码的程序员', '用 AI 寫程式的工程師', 'Programmers who code with AI', 'AI と一緒にコードを書くプログラマー', 'AI 로 코딩하는 프로그래머', 'Pengatur cara yang menulis kod dengan AI', 'Lập trình viên viết code cùng AI', 'Programmeurs qui codent avec l’IA', 'Programadores que escriben código con IA', 'Programmierer, die mit KI coden'),
  rag: D('要做知识库问答或 AI 搜索的团队', '要做知識庫問答或 AI 搜尋的團隊', 'Teams building knowledge-base Q&A or AI search', 'ナレッジ検索や AI 検索を作るチーム', '지식 베이스 Q&A 나 AI 검색을 만드는 팀', 'Pasukan yang membina soal jawab pangkalan pengetahuan atau carian AI', 'Nhóm làm hỏi đáp tri thức hoặc tìm kiếm AI', 'Équipes qui construisent une recherche IA ou des questions-réponses sur leurs documents', 'Equipos que crean búsqueda con IA o preguntas sobre su documentación', 'Teams, die Wissens-Q&A oder KI-Suche bauen'),
  multimodal: D('做语音、图像或视频 AI 的开发者与创作者', '做語音、圖像或影片 AI 的開發者與創作者', 'Developers and creators working on voice, image or video AI', '音声・画像・動画 AI を扱う開発者とクリエイター', '음성·이미지·영상 AI 를 다루는 개발자와 크리에이터', 'Pembangun dan pencipta AI suara, imej atau video', 'Lập trình viên và nhà sáng tạo làm AI giọng nói, hình ảnh, video', 'Développeurs et créateurs travaillant sur l’IA voix, image ou vidéo', 'Desarrolladores y creadores de IA de voz, imagen o vídeo', 'Entwickler und Kreative für Sprach-, Bild- oder Video-KI'),
  infra: D('部署、训练或评测模型的工程师', '部署、訓練或評測模型的工程師', 'Engineers deploying, training or evaluating models', 'モデルをデプロイ・学習・評価するエンジニア', '모델을 배포·학습·평가하는 엔지니어', 'Jurutera yang menggunakan, melatih atau menilai model', 'Kỹ sư triển khai, huấn luyện hoặc đánh giá mô hình', 'Ingénieurs qui déploient, entraînent ou évaluent des modèles', 'Ingenieros que despliegan, entrenan o evalúan modelos', 'Ingenieure, die Modelle betreiben, trainieren oder bewerten'),
  other: D('关注 AI 开源动向的开发者', '關注 AI 開源動態的開發者', 'Developers following open-source AI', 'オープンソース AI を追う開発者', '오픈소스 AI 를 따라가는 개발자', 'Pembangun yang mengikuti AI sumber terbuka', 'Lập trình viên theo dõi AI mã nguồn mở', 'Développeurs qui suivent l’IA open source', 'Desarrolladores que siguen la IA de código abierto', 'Entwickler, die Open-Source-KI verfolgen'),
  list: D('想快速找到相关资源的学习者和开发者', '想快速找到相關資源的學習者與開發者', 'Learners and developers looking for curated resources', '厳選リソースを探す学習者と開発者', '엄선된 자료를 찾는 학습자와 개발자', 'Pelajar dan pembangun yang mencari sumber pilihan', 'Người học và lập trình viên cần tài nguyên tuyển chọn', 'Apprenants et développeurs qui cherchent des ressources triées', 'Estudiantes y desarrolladores que buscan recursos seleccionados', 'Lernende und Entwickler auf der Suche nach kuratierten Ressourcen'),
  course: D('想从零动手学习的学生和工程师', '想從零動手學習的學生與工程師', 'Students and engineers learning hands-on from scratch', 'ゼロから手を動かして学ぶ学生とエンジニア', '처음부터 직접 배우려는 학생과 엔지니어', 'Pelajar dan jurutera yang belajar secara praktikal dari asas', 'Sinh viên và kỹ sư muốn tự học từ đầu', 'Étudiants et ingénieurs qui apprennent en pratiquant', 'Estudiantes e ingenieros que aprenden desde cero', 'Studierende und Ingenieure, die praktisch von Grund auf lernen'),
  security: D('做安全研究与红队测试的人', '做資安研究與紅隊演練的人', 'Security researchers and red teamers', 'セキュリティ研究者やレッドチーム', '보안 연구자와 레드팀', 'Penyelidik keselamatan dan pasukan merah', 'Nhà nghiên cứu bảo mật và red team', 'Chercheurs en sécurité et red teams', 'Investigadores de seguridad y equipos rojos', 'Sicherheitsforscher und Red Teams'),
  codingagents: D('使用 Claude Code、Codex 等编程智能体的开发者', '使用 Claude Code、Codex 等程式代理的開發者', 'Developers using coding agents such as Claude Code or Codex', 'Claude Code や Codex などを使う開発者', 'Claude Code, Codex 같은 코딩 에이전트를 쓰는 개발자', 'Pembangun yang menggunakan ejen pengekodan seperti Claude Code atau Codex', 'Lập trình viên dùng tác tử lập trình như Claude Code, Codex', 'Développeurs qui utilisent Claude Code, Codex et autres agents de code', 'Desarrolladores que usan agentes como Claude Code o Codex', 'Entwickler, die Coding-Agenten wie Claude Code oder Codex nutzen'),
};
const PRIV = D('，尤其重视隐私、想本地部署的人', '，特別是重視隱私、想本機部署的人', ', especially if you want to keep it private and local', '（特にプライバシー重視でローカル運用したい人）', ', 특히 개인정보를 지키며 로컬로 쓰고 싶은 분', ', terutamanya yang mahu privasi dan penggunaan lokal', ', nhất là ai cần riêng tư và chạy cục bộ', ', surtout si vous tenez à la confidentialité et au local', ', sobre todo si quieres privacidad y uso local', ', besonders wenn Datenschutz und lokaler Betrieb wichtig sind');
const LANG_IN = D('{l} 实现的', '{l} 實作的', '{l}', '{l} 製の', '{l} 기반', '{l}', '{l}', '{l}', '{l}', '{l}');

function kindCat(L, kind, cat) {
  const k = KIND[kind][L], c = CAT_PHRASE[cat][L];
  switch (L) {
    case 'zh-cn': case 'zh-tw': return kind === 'server' || kind === 'model' && cat === 'llm' ? k : `${c}${k}`;
    case 'ja': return `${c}${k}`;
    case 'ko': return `${c} ${k}`;
    case 'en': return `${c} ${k}`;
    case 'de': return `${k} ${c}`;
    default: return `${k} ${c}`;
  }
}
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);

export function classify({ repo, desc, topics, readme }) {
  const name = repo.split('/')[1].replace(/[-_.]/g, ' ');
  const head = `${name} ${desc || ''} ${(topics || []).join(' ').replace(/-/g, ' ')}`;
  const full = `${head} ${(readme || '').slice(0, 2500)}`;
  const ai = AI_RE.test(head) || (topics || []).some(t => /^(ai|llm|llms|machine-learning|deep-learning|ai-agents?|agents|mcp|rag|generative-ai|chatgpt|openai|claude|nlp|computer-vision|artificial-intelligence)$/.test(t)) || (AI_RE.test((readme || '').slice(0, 1500)) && /\b(llm|ai agents?|large language model|machine learning)\b/i.test(readme || ''));
  const cat = (CAT_RULES.find(([, re]) => re.test(head)) || CAT_RULES.find(([, re]) => re.test(full)) || ['other'])[0];
  const kind = (KIND_RULES.find(([, re]) => re.test(head)) || KIND_RULES.find(([, re]) => re.test(full.slice(0, 1200))) || ['project'])[0];
  const near = `${head} ${(readme || '').slice(0, 1200)}`;
  const feats = FEAT_RULES.filter(([k, re]) => re.test(near) && !(k === 'cli' && kind === 'cli') && !(k === 'mcp' && kind === 'server')).map(([k]) => k)
    .filter(k => !(cat === 'multimodal' && (k === 'voice' || k === 'video' || k === 'image') && false)).slice(0, 3);
  return { ai, cat, kind, feats };
}

export function summarize({ cat, kind, feats }, lang) {
  const one = {}, who = {};
  for (const L of LOCS) {
    const pre = lang && !['zh-cn', 'zh-tw', 'ja', 'ko'].includes(L) ? '' : lang ? LANG_IN[L].replace('{l}', lang) + (L === 'ko' ? ' ' : '') : '';
    let s = pre + kindCat(L, kind, cat);
    if (['en', 'ms', 'vi', 'fr', 'es', 'de'].includes(L)) {
      s = cap(s);
      if (lang) s += ({ en: ` in ${lang}`, ms: ` dalam ${lang}`, vi: ` viết bằng ${lang}`, fr: ` en ${lang}`, es: ` en ${lang}`, de: ` in ${lang}` })[L];
    }
    const fs = feats.map(f => FEAT[f][L]);
    if (fs.length) s += (L.startsWith('zh') ? '，' : L === 'ja' ? '。' : ' · ') + fs.join(L.startsWith('zh') || L === 'ja' ? '、' : ', ');
    one[L] = s.replace(/(的|の)(?=[A-Za-z])/g, '$1 ');
    let w = WHO[kind === 'list' ? 'list' : kind === 'course' ? 'course' : feats.includes('security') ? 'security' : (feats.includes('codingagents') && (cat === 'coding' || cat === 'agents')) ? 'codingagents' : cat][L];
    if (feats.includes('local') || feats.includes('selfhost')) w += PRIV[L];
    who[L] = w;
  }
  return { one, who };
}
