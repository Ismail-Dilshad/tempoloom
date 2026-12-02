// Settings → AI: who answers in Ask AI. On this computer with Ollama (free, private, works offline; any model
// it has, a cloud model marked as such), or Claude with your own Anthropic API key, which you paste here and
// which is kept in Windows Credential Manager (this page only ever learns whether one is kept). It says plainly
// what leaves the computer with each choice.
import {useCallback, useEffect, useState} from 'react';
import {Icon} from '@/ui/Icon';
import {ai, type AiSettings, type AiSetup, type AiStatus, type LocalModel} from '@/lib/ipc';
import {AI_CHANGED} from '@/features/assistant/Assistant';

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const gb = (n: number) => `${(n / 1e9).toFixed(1)} GB`;

export function AiPage({onNotice}: {onNotice: (message: string, bad?: boolean) => void}) {
  const [setup, setSetup] = useState<AiSetup | null>(null);
  const [status, setStatus] = useState<AiStatus | null>(null);
  const [checking, setChecking] = useState(false);
  const [key, setKey] = useState('');

  const check = useCallback(async () => {
    setChecking(true);
    try {
      setStatus(await ai.status());
    } catch (e) {
      onNotice(message(e), true);
    } finally {
      setChecking(false);
    }
  }, [onNotice]);

  useEffect(() => {
    void ai
      .setup()
      .then(setSetup)
      .catch(e => onNotice(message(e), true));
    void check();
  }, [check, onNotice]);

  const save = async (change: Partial<AiSettings>) => {
    if (!setup) return;
    try {
      const settings = await ai.save({...setup.settings, ...change});
      setSetup({...setup, settings});
      window.dispatchEvent(new Event(AI_CHANGED));
      await check();
    } catch (e) {
      onNotice(message(e), true);
    }
  };

  const saveKey = async () => {
    try {
      await ai.setKey(key);
      setKey('');
      setSetup(s => (s ? {...s, keySet: true} : s));
      onNotice('Key saved');
      window.dispatchEvent(new Event(AI_CHANGED));
      await check();
    } catch (e) {
      onNotice(message(e), true);
    }
  };
  const clearKey = async () => {
    try {
      await ai.clearKey();
      setSetup(s => (s ? {...s, keySet: false} : s));
      onNotice('Key removed');
      window.dispatchEvent(new Event(AI_CHANGED));
      await check();
    } catch (e) {
      onNotice(message(e), true);
    }
  };

  const settings = setup?.settings;
  const provider = settings?.provider ?? 'ollama';
  const models = status?.provider === 'ollama' ? status.models : [];
  const chosen = status?.provider === 'ollama' ? status.model : null;

  return (
    <div className="cc-set-body cc-brain cc-aiset">
      <header className="cc-brain-head">
        <h3>AI</h3>
        <p className="cc-set-note">Who answers in Ask AI. It reads your project and what the brain knows, and advises; the edits stay yours for now.</p>
      </header>

      <div className="cc-aiset-who" role="radiogroup" aria-label="Who answers">
        <button type="button" role="radio" aria-checked={provider === 'ollama'} disabled={!settings} onClick={() => void save({provider: 'ollama'})}>
          <Icon name="monitor" />
          <span>
            <b>On this computer</b>
            <small>Ollama: free, private, works offline</small>
          </span>
        </button>
        <button type="button" role="radio" aria-checked={provider === 'claude'} disabled={!settings} onClick={() => void save({provider: 'claude'})}>
          <Icon name="cloud" />
          <span>
            <b>Claude</b>
            <small>Anthropic: the best answers, with your own API key</small>
          </span>
        </button>
      </div>

      <section className="cc-aiset-card" aria-label={provider === 'ollama' ? 'Ollama' : 'Claude'}>
        <div className="cc-aiset-state" data-ready={status?.ready ? '' : undefined} role="status">
          <span className="cc-aiset-dot" aria-hidden="true" />
          <span>
            {!status
              ? 'Checking…'
              : status.ready
                ? `Ready: ${status.model}${status.local ? ', on this computer' : ', online'}`
                : (status.problem ?? 'Not ready')}
          </span>
          <button type="button" className="cc-btn sm ghost" disabled={checking} onClick={() => void check()}>
            <Icon name="refresh-cw" />
            <span>{checking ? 'Checking…' : 'Check again'}</span>
          </button>
        </div>

        {provider === 'ollama' ? (
          models.length > 0 && (
            <ul className="cc-aiset-models" role="radiogroup" aria-label="Model">
              {models.map((m: LocalModel) => (
                <li key={m.name}>
                  <button type="button" role="radio" aria-checked={chosen === m.name} onClick={() => void save({ollamaModel: m.name})}>
                    <span className="cc-aiset-radio" aria-hidden="true" />
                    <b>{m.name}</b>
                    <small>{[m.about, m.size ? gb(m.size) : null].filter(Boolean).join(', ')}</small>
                    {m.cloud && (
                      <span className="cc-aiset-badge" data-tooltip="Run on Ollama’s servers: your messages leave this computer">
                        <Icon name="cloud" />
                        Cloud
                      </span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )
        ) : (
          <div className="cc-aiset-claude">
            <label className="cc-brain-field">
              <span>Model</span>
              <span className="cc-brain-select">
                <select aria-label="Claude model" value={settings?.claudeModel} onChange={e => void save({claudeModel: e.target.value})}>
                  {setup?.claudeModels.map(([id, name]) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </select>
                <Icon name="chevron-down" />
              </span>
            </label>
            {setup?.keySet ? (
              <div className="cc-aiset-key" data-set="">
                <Icon name="lock" />
                <span>Your API key is kept in Windows Credential Manager.</span>
                <button type="button" className="cc-btn sm ghost cc-danger" onClick={() => void clearKey()}>
                  Remove key
                </button>
              </div>
            ) : (
              <form
                className="cc-aiset-key"
                aria-label="API key"
                onSubmit={e => {
                  e.preventDefault();
                  if (key.trim()) void saveKey();
                }}
              >
                <label className="cc-brain-field">
                  <span>Your Anthropic API key (from console.anthropic.com)</span>
                  <input type="password" value={key} autoComplete="off" spellCheck={false} placeholder="sk-ant-…" aria-label="Anthropic API key" onChange={e => setKey(e.target.value)} />
                </label>
                <button type="submit" className="cc-btn sm primary" disabled={!key.trim()}>
                  Save key
                </button>
              </form>
            )}
          </div>
        )}
      </section>

      <p className="cc-aiset-privacy">
        <Icon name="info" />
        <span>
          {provider === 'ollama'
            ? 'On this computer, nothing leaves it. A cloud model in Ollama sends your message, an outline of the project and the brain items it uses to Ollama’s servers.'
            : 'With Claude, your message, an outline of the project and the brain items it uses are sent to Anthropic, and use is billed to your API key.'}
        </span>
      </p>
    </div>
  );
}
