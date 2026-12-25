const base64ToBlob = (base64: string, mimeType: string) => {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: mimeType });
};

export const transcribeCaptionAudio = async (audioBase64: string, mimeType: string) => {
  const apiKey = import.meta.env.VITE_API_KEY;
  if (!apiKey) throw new Error('Missing VITE_API_KEY for caption transcription.');

  const extension = mimeType.includes('mp4') ? 'mp4' : mimeType.includes('ogg') ? 'ogg' : 'webm';
  const file = new File([base64ToBlob(audioBase64, mimeType)], `caption.${extension}`, { type: mimeType });
  const formData = new FormData();
  formData.append('file', file);
  formData.append('model', 'gpt-transcribe');

  const response = await fetch('https://api.openai.com/v1/audio/transcriptions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}` },
    body: formData
  });
  const data = await response.json();
  if (!response.ok) {
    throw new Error(data?.error?.message || 'Caption transcription failed.');
  }
  return String(data.text || '').trim();
};
