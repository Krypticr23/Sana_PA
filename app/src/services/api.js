import { Platform } from 'react-native';
import axios from 'axios';
import { fetch as streamingFetch } from 'expo/fetch';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { SANA_URL, SANA_API_KEY } from '../config';

// Preset servers, reached privately over Tailscale (end-to-end encrypted, no
// public URL). The Mac is the default. "tunnel" (a public ngrok URL) only
// appears once SANA_URL in src/config.js is set to a real address.
const TUNNEL_CONFIGURED = !!SANA_URL && !SANA_URL.includes('YOUR-DOMAIN');

export const SERVERS = {
  mac: {
    id: 'mac',
    name: 'MacBook',
    label: 'Smart Brain',
    url: 'http://100.106.5.75:8000',
    description: 'Qwen 3.5 35B, over Tailscale',
  },
  jetson: {
    id: 'jetson',
    name: 'Jetson',
    label: 'Always On',
    url: 'http://100.72.202.14:8000',
    description: 'Low power, Tailscale network',
  },
  ...(TUNNEL_CONFIGURED
    ? { tunnel: { id: 'tunnel', name: 'Tunnel', label: 'Anywhere', url: SANA_URL, description: 'Public URL (ngrok)' } }
    : {}),
};

const USER_ID = 'krishna';
const DEFAULT_SERVER_ID = 'mac';

const getActiveServer = async () => {
  const customUrl = await AsyncStorage.getItem('sana_custom_url');
  if (customUrl) return customUrl;
  const serverId = (await AsyncStorage.getItem('sana_server_id')) || DEFAULT_SERVER_ID;
  return SERVERS[serverId] ? SERVERS[serverId].url : SERVERS[DEFAULT_SERVER_ID].url;
};

// API key: AsyncStorage override wins, otherwise the baked-in config value.
export const getApiKey = async () => {
  const stored = await AsyncStorage.getItem('sana_api_key');
  return stored || SANA_API_KEY;
};

export const setApiKey = async (key) => {
  await AsyncStorage.setItem('sana_api_key', key);
};

const authHeaders = async (extra = {}) => {
  const key = await getApiKey();
  return { ...extra, 'X-SANA-Key': key };
};

const api = async () => {
  const baseURL = await getActiveServer();
  const headers = await authHeaders({ 'Content-Type': 'application/json' });
  // Long timeout: a big model can take minutes to load on the first message.
  return axios.create({ baseURL, timeout: 300000, headers });
};

export const sendMessage = async (message) => {
  const conversationId = await AsyncStorage.getItem('conversation_id');
  const client = await api();
  const response = await client.post('/chat/', {
    message,
    user_id: USER_ID,
    conversation_id: conversationId || null,
  });
  if (response.data.conversation_id) {
    await AsyncStorage.setItem('conversation_id', response.data.conversation_id);
  }
  return response.data;
};

// Streams a reply. onEvent receives each event from POST /chat/stream:
// thinking / delta / status / reset text pieces, then done (or error).
// Resolves with the final 'done' event; throws with .detail on failure.
export const streamMessage = async (message, { think = null, onEvent } = {}) => {
  const conversationId = await AsyncStorage.getItem('conversation_id');
  const baseURL = await getActiveServer();
  const headers = await authHeaders({ 'Content-Type': 'application/json', Accept: 'application/x-ndjson' });
  const response = await streamingFetch(baseURL.replace(/\/$/, '') + '/chat/stream', {
    method: 'POST',
    headers,
    body: JSON.stringify({ message, user_id: USER_ID, conversation_id: conversationId || null, think }),
  });
  if (!response.ok) {
    const error = new Error('Request failed with status code ' + response.status);
    error.response = { status: response.status, data: await response.json().catch(() => ({})) };
    throw error;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let final = null;
  const handle = (line) => {
    if (!line.trim()) return;
    const event = JSON.parse(line);
    if (event.type === 'error') {
      const error = new Error(event.detail);
      error.response = { status: 500, data: { detail: event.detail } };
      throw error;
    }
    if (event.type === 'done') final = event;
    if (onEvent) onEvent(event);
  };
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop();
    lines.forEach(handle);
  }
  handle(buffer);

  if (!final) throw new Error('The reply stream ended early');
  if (final.conversation_id) await AsyncStorage.setItem('conversation_id', final.conversation_id);
  return final;
};

export const checkHealth = async (serverUrl) => {
  try {
    const baseURL = serverUrl || (await getActiveServer());
    const headers = await authHeaders();
    const client = axios.create({ baseURL, timeout: 5000, headers });
    const response = await client.get('/health/');
    return response.data;
  } catch (error) {
    return { status: 'offline', error: error.message };
  }
};

export const checkOllama = async (serverUrl) => {
  try {
    const baseURL = serverUrl || (await getActiveServer());
    const headers = await authHeaders();
    const client = axios.create({ baseURL, timeout: 5000, headers });
    const response = await client.get('/health/ollama');
    return response.data;
  } catch (error) {
    return { status: 'offline', error: error.message };
  }
};

export const newConversation = async () => {
  await AsyncStorage.removeItem('conversation_id');
};

export const getConversations = async () => {
  try {
    const client = await api();
    const response = await client.get('/chat/history/' + USER_ID);
    return response.data;
  } catch (error) {
    console.log('[SANA] getConversations error:', error.message);
    return [];
  }
};

export const loadConversation = async (conversationId) => {
  const client = await api();
  const response = await client.get('/chat/history/' + USER_ID + '/' + conversationId);
  await AsyncStorage.setItem('conversation_id', conversationId);
  return response.data;
};

export const deleteConversation = async (conversationId) => {
  const client = await api();
  const response = await client.delete('/chat/history/' + USER_ID + '/' + conversationId);
  const activeId = await AsyncStorage.getItem('conversation_id');
  if (activeId === conversationId) {
    await AsyncStorage.removeItem('conversation_id');
  }
  return response.data;
};

export const deleteAllConversations = async () => {
  const client = await api();
  const response = await client.delete('/chat/history/' + USER_ID);
  await AsyncStorage.removeItem('conversation_id');
  return response.data;
};

export const getCurrentServerId = async () => {
  const custom = await AsyncStorage.getItem('sana_custom_url');
  if (custom) return 'custom';
  // A saved id may point at a preset that no longer exists (e.g. tunnel).
  const saved = await AsyncStorage.getItem('sana_server_id');
  return saved && SERVERS[saved] ? saved : DEFAULT_SERVER_ID;
};

export const setServer = async (serverId) => {
  await AsyncStorage.removeItem('sana_custom_url');
  await AsyncStorage.setItem('sana_server_id', serverId);
  await AsyncStorage.removeItem('conversation_id');
};

export const setCustomUrl = async (url) => {
  await AsyncStorage.setItem('sana_custom_url', url);
  await AsyncStorage.removeItem('conversation_id');
};

export const clearCustomUrl = async () => {
  await AsyncStorage.removeItem('sana_custom_url');
};

export const getCustomUrl = async () => {
  return (await AsyncStorage.getItem('sana_custom_url')) || '';
};

// ---- Tasks (Apple Reminders, Mac server only) ----
export const getTasks = async () => {
  const client = await api();
  const response = await client.get('/tasks/');
  return response.data.tasks || [];
};

export const createTask = async (title, due) => {
  const client = await api();
  const response = await client.post('/tasks/', { title, due: due || null });
  return response.data.task;
};

export const completeTask = async (taskId, completed = true) => {
  const client = await api();
  const response = await client.post('/tasks/' + encodeURIComponent(taskId) + '/complete', { completed });
  return response.data.task;
};

export const deleteTask = async (taskId) => {
  const client = await api();
  const response = await client.delete('/tasks/' + encodeURIComponent(taskId));
  return response.data;
};

// ---- Morning brief ----
// withSummary=false returns just the events/tasks, fast. With the summary it
// waits on the model, which can take a while when the model first loads.
export const getBrief = async (withSummary = true) => {
  const client = await api();
  const response = await client.get('/brief/', {
    params: { user_id: USER_ID, summary: withSummary },
    timeout: withSummary ? 300000 : 30000,
  });
  return response.data;
};

// ---- Long-term memory ----
export const getFacts = async () => {
  const client = await api();
  const response = await client.get('/memory/' + USER_ID);
  return response.data.facts || [];
};

export const deleteFact = async (factId) => {
  const client = await api();
  const response = await client.delete('/memory/' + USER_ID + '/' + encodeURIComponent(factId));
  return response.data;
};

// Header status: is the active server up, and which model is it running?
export const getServerInfo = async () => {
  try {
    const baseURL = await getActiveServer();
    const headers = await authHeaders();
    const client = axios.create({ baseURL, timeout: 5000, headers });
    const response = await client.get('/health/tools');
    return { status: 'online', model: response.data.model };
  } catch (error) {
    return { status: 'offline', model: null };
  }
};

// ---- Voice (local Whisper + Piper on the Mac) ----
// Uploads a recording (file:// on phones, blob: on web) and returns the text.
export const transcribeAudio = async (uri) => {
  const form = new FormData();
  if (uri.startsWith('blob:') || uri.startsWith('data:')) {
    const blob = await (await fetch(uri)).blob();
    form.append('audio', blob, blob.type.includes('webm') ? 'speech.webm' : 'speech.m4a');
  } else {
    form.append('audio', { uri, name: 'speech.m4a', type: 'audio/m4a' });
  }
  const baseURL = await getActiveServer();
  const headers = await authHeaders({ 'Content-Type': 'multipart/form-data' });
  const client = axios.create({ baseURL, timeout: 120000, headers });
  const response = await client.post('/voice/transcribe', form);
  return (response.data.text || '').trim();
};

// An audio source the player can stream SANA's spoken reply from. Phones'
// players send the API-key header themselves; the web player can't, so on web
// fetch the WAV here and hand over a local blob URL.
export const speechSource = async (text) => {
  const baseURL = (await getActiveServer()).replace(/\/$/, '');
  const uri = baseURL + '/voice/speak?text=' + encodeURIComponent(text);
  const headers = await authHeaders();
  if (Platform.OS !== 'web') return { uri, headers };
  const response = await fetch(uri, { headers });
  if (!response.ok) throw new Error('Speech request failed with status ' + response.status);
  return URL.createObjectURL(await response.blob());
};
