import {useEffect, useState} from 'react';
import {AI_CHANGED} from '@/features/assistant/Assistant';
import {ai, type AiConnection, type AiProvider, type AiSetup, type AiStatus} from '@/lib/ipc';
import {Icon} from '@/ui/Icon';
import {SearchField} from '@/ui/SearchField';

interface ProviderRow {
  id: string;
  name: string;
  description: string;
  transport: AiProvider;
  base?: string;
  protocol?: AiConnection['protocol'];
}

const groups: {name: string; providers: ProviderRow[]}[] = [
  {name: 'AI providers', providers: [
    {id: 'openai', name: 'OpenAI', description: 'ChatGPT and Codex models', transport: 'compatible', base: 'https://api.openai.com/v1', protocol: 'responses'},
    {id: 'anthropic', name: 'Anthropic', description: 'Claude models', transport: 'claude'},
    {id: 'google', name: 'Google', description: 'Gemini models', transport: 'compatible', base: 'https://generativelanguage.googleapis.com/v1beta/openai'},
    {id: 'xai', name: 'xAI', description: 'Grok models', transport: 'compatible', base: 'https://api.x.ai/v1'},
    {id: 'deepseek', name: 'DeepSeek', description: 'DeepSeek models', transport: 'compatible', base: 'https://api.deepseek.com'},
    {id: 'mistral', name: 'Mistral AI', description: 'Mistral models', transport: 'compatible', base: 'https://api.mistral.ai/v1'},
    {id: 'groq', name: 'Groq', description: 'Hosted open-weight models', transport: 'compatible', base: 'https://api.groq.com/openai/v1'},
    {id: 'nvidia', name: 'NVIDIA', description: 'NIM model catalog', transport: 'compatible', base: 'https://integrate.api.nvidia.com/v1'},
  ]},
  {name: 'Model routers', providers: [
    {id: 'openrouter', name: 'OpenRouter', description: 'Models from multiple providers', transport: 'compatible', base: 'https://openrouter.ai/api/v1'},
    {id: 'tokenrouter', name: 'TokenRouter', description: 'TokenRouter.io model gateway', transport: 'compatible', base: 'https://api.tokenrouter.io/v1'},
  ]},
  {name: 'On this computer', providers: [
    {id: 'ollama', name: 'Ollama', description: 'Models available in your Ollama installation', transport: 'ollama'},
  ]},
];
const providers = groups.flatMap(group => group.providers);
const message = (error: unknown) => error instanceof Error ? error.message : String(error);

function savedModel(setup: AiSetup, row: ProviderRow) {
  const settings = setup.settings;
  if (row.transport === 'ollama') return settings.ollamaModel;
  if (row.transport === 'claude') return settings.claudeModel;
  if (settings.apiBase === row.base && !settings.connections?.[row.id]) return settings.apiModel;
  return settings.connections?.[row.id]?.model ?? '';
}

function hasKey(setup: AiSetup, row: ProviderRow) {
  if (!row.base) return setup.keySet;
  return setup.connectedEndpoints?.includes(row.base) || (setup.settings.apiBase === row.base && setup.apiKeySet);
}

function activeRow(setup: AiSetup) {
  const settings = setup.settings;
  if (settings.provider === 'ollama') return 'ollama';
  if (settings.provider === 'claude') return 'anthropic';
  return settings.apiConnection || providers.find(row => row.base === settings.apiBase)?.id;
}

export function AiPage({onNotice}: {onNotice: (message: string, bad?: boolean) => void}) {
  const [setup, setSetup] = useState<AiSetup | null>(null);
  const [loadError, setLoadError] = useState('');
  const [open, setOpen] = useState<string>();
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    void ai.setup().then(initial => { if (live) setSetup(initial); }, error => { if (live) setLoadError(message(error)); });
    return () => { live = false; };
  }, []);

  const visible = groups.map(group => ({...group, providers: group.providers.filter(row =>
    (row.name + ' ' + row.description).toLowerCase().includes(query.trim().toLowerCase()))}));
  const currentId = setup ? activeRow(setup) : undefined;
  const current = providers.find(row => row.id === currentId);
  const currentModel = setup && current ? savedModel(setup, current) : '';
  return (
    <div className="cc-set-body cc-connect">
      <header className="cc-set-heading">
        <div>
          <h3>AI Models</h3>
          <p className="cc-set-note">
            {current ? <>Ask AI uses {current.name}{currentModel && <> · <bdi>{currentModel}</bdi></>}</> : 'Choose a provider and model for Ask AI.'}
          </p>
        </div>
      </header>
      <div className="cc-connect-search">
        <SearchField className="cc-set-search" label="Search providers" value={query} onChange={e => setQuery(e.target.value)} disabled={busy} />
      </div>
      <div className="cc-set-scroll cc-connect-list">
        {!setup && <p className="cc-set-empty" role="status">{loadError || 'Loading connections…'}</p>}
        {setup && visible.every(group => !group.providers.length) && <p className="cc-set-empty" role="status">No providers match your search.</p>}
        {setup && visible.filter(group => group.providers.length > 0).map(group => (
          <section key={group.name} aria-label={group.name}>
            <h4>{group.name}</h4>
            <ul className="cc-set-rows">
              {group.providers.map(row => {
                const expanded = open === row.id;
                const active = currentId === row.id;
                const connected = row.transport === 'ollama' ? active || !!setup.settings.ollamaModel : hasKey(setup, row);
                return (
                  <li key={row.id} className="cc-set-entry" data-open={expanded ? '' : undefined}>
                    <button type="button" className="cc-set-row" aria-expanded={expanded}
                      aria-label={(expanded ? 'Close' : connected ? 'Manage' : 'Connect') + ' ' + row.name}
                      disabled={busy} onClick={() => setOpen(expanded ? undefined : row.id)}>
                      <span className="cc-set-row-text">
                        <b>{row.name}</b>
                        <span className="cc-set-row-caption">{row.description}</span>
                      </span>
                      <span className="cc-set-row-tag" data-active={active ? '' : undefined}>
                        {active ? 'In use' : connected ? 'Manage' : 'Connect'}
                      </span>
                      <Icon name="chevron-down" />
                    </button>
                    {expanded && <ProviderConnection row={row} setup={setup} setSetup={setSetup} busy={busy} setBusy={setBusy} onNotice={onNotice} />}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}

interface ConnectionProps {
  row: ProviderRow;
  setup: AiSetup;
  setSetup: (setup: AiSetup) => void;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  onNotice: (text: string, bad?: boolean) => void;
}

function ProviderConnection({row, setup, setSetup, busy, setBusy, onNotice}: ConnectionProps) {
  const [key, setKey] = useState('');
  const [address, setAddress] = useState(setup.settings.ollamaUrl);
  const [manual, setManual] = useState('');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState(savedModel(setup, row));
  const [status, setStatus] = useState<AiStatus>();
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState('');
  const settings = setup.settings;
  const local = row.transport === 'ollama';
  const connected = !local && hasKey(setup, row);
  const id = row.base ? row.id : undefined;

  function withProfile(model: string) {
    if (!row.base) return settings;
    return {...settings, connections: {...settings.connections, [row.id]: {
      base: row.base, model, protocol: row.protocol ?? 'chatCompletions',
    }}};
  }

  useEffect(() => {
    if (!local && !connected) return;
    let live = true;
    setPending(true);
    void ai.status(row.transport, id).then(result => {
      if (live) setStatus(result);
    }, error => {
      if (live) setProblem(message(error));
    }).finally(() => { if (live) setPending(false); });
    return () => { live = false; };
  }, [connected, id, local, row.transport]);

  async function update(work: () => Promise<void>) {
    setBusy(true);
    setProblem('');
    try {
      await work();
    } catch (error) {
      setProblem(message(error));
    } finally {
      setBusy(false);
    }
  }

  async function discover() {
    if (local && address.trim() !== settings.ollamaUrl) {
      setSetup({...setup, settings: await ai.save({...settings, ollamaUrl: address.trim()})});
    }
    if (row.base && !settings.connections?.[row.id]) {
      setSetup({...setup, settings: await ai.save(withProfile(savedModel(setup, row)))});
    }
    if (key.trim()) {
      await ai.setKey(key.trim(), row.base);
      setKey('');
      setSetup(await ai.setup());
    }
    // Saving the first key triggers model discovery when the row becomes connected.
    if (local || connected) setStatus(await ai.status(row.transport, id));
    if (activeRow(setup) === row.id) window.dispatchEvent(new Event(AI_CHANGED));
  }

  async function activate() {
    const model = manual.trim() || selected || (local ? status?.model : undefined);
    if (!model) return;
    const next = {...withProfile(model), provider: row.transport};
    if (row.base) next.apiConnection = row.id;
    else if (local) next.ollamaModel = model;
    else next.claudeModel = model;
    const saved = await ai.save(next);
    setSetup({...setup, settings: saved});
    setSelected(savedModel({...setup, settings: saved}, row));
    setManual('');
    window.dispatchEvent(new Event(AI_CHANGED));
    onNotice('Ask AI now uses ' + model + '.');
  }

  const models = status?.models.filter(model =>
    (model.name + ' ' + model.about).toLowerCase().includes(search.trim().toLowerCase())) ?? [];
  const model = manual.trim() || selected || (local ? status?.model : undefined);
  return (
    <div className="cc-connect-detail" aria-label={row.name + ' connection'}>
      <form className="cc-connect-credentials" onSubmit={e => { e.preventDefault(); void update(discover); }}>
        {local ? (
          <label className="cc-set-field"><span>Local Ollama address</span>
            <input type="url" className="cc-input-surface" value={address} required disabled={busy} onChange={e => setAddress(e.target.value)} />
          </label>
        ) : (
          <label className="cc-set-field"><span>API key</span>
            <input type="password" aria-label={row.name + ' API key'} className="cc-input-surface" value={key}
              placeholder={connected ? 'Saved in your credential store' : undefined} autoComplete="off" disabled={busy}
              onChange={e => setKey(e.target.value)} />
          </label>
        )}
        <button type="submit" className="cc-btn sm" disabled={busy || pending || (!local && !connected && !key.trim())}>
          {pending ? 'Checking…' : connected || local ? 'Refresh models' : 'Connect'}
        </button>
      </form>
      {connected && <button type="button" className="cc-btn sm ghost cc-connect-remove" disabled={busy} onClick={() => void update(async () => {
        await ai.clearKey(row.base);
        setSetup(await ai.setup());
        setStatus(undefined);
        setKey('');
        window.dispatchEvent(new Event(AI_CHANGED));
      })}>Remove key</button>}
      {(problem || status?.problem) && <p className="cc-set-note" role="status">{problem || status?.problem}</p>}
      {(local || connected) && (
        <>
          {Boolean(status?.models.length) && <div className="cc-connect-models">
            <SearchField className="cc-set-search" label={'Search ' + row.name + ' models'} value={search} onChange={e => setSearch(e.target.value)} />
            <div role="group" aria-label="Available models" className="cc-connect-model-list">
              {models.map(item => <button type="button" key={item.name} disabled={busy}
                aria-pressed={!manual && (selected || status?.model) === item.name}
                onClick={() => { setSelected(item.name); setManual(''); }}>
                <span>{item.about && !local ? item.about : item.name}</span>
                {item.about && !local && item.about !== item.name && <small>{item.name}</small>}
                {item.cloud && <small>Ollama Cloud</small>}
              </button>)}
              {!models.length && <p className="cc-set-note">No models match your search.</p>}
            </div>
          </div>}
          {!local && <label className="cc-set-field"><span>Model ID</span>
            <input className="cc-input-surface" placeholder={selected || 'Enter a model ID'} value={manual} disabled={busy}
              spellCheck={false} onChange={e => setManual(e.target.value)} />
          </label>}
          <div className="cc-connect-use">
            {model && <span>{model}</span>}
            <button type="button" className="cc-btn sm primary" disabled={!model || busy || pending} onClick={() => void update(activate)}>Use model</button>
          </div>
          {(!local || status?.models.some(item => item.name === model && item.cloud)) &&
            <p className="cc-set-note">Ask AI sends your message, a project outline, and relevant Brain entries to {row.name}.</p>}
        </>
      )}
    </div>
  );
}
