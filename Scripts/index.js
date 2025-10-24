console.log("Javascript Connected")

const EAS_TONE_MARK = 2083.3;                       // FSK Mark Frequency (Hz)
const EAS_TONE_SPACE = 1562.5;                      // FSK Space Frequency (Hz)
const EAS_BAUD_RATE = 520.83;                       // Bits per second (Official EAS Speed)
const EAS_BIT_DURATION = 1 / EAS_BAUD_RATE;         // Bit duration in seconds (~1.92ms)
const EAS_CHAR_DURATION = EAS_BIT_DURATION * 10.5;  // 10.5 bits per character (Start + 8 Data + 1.5 Stop)
const AUDIO_SAMPLE_RATE = 44100;

// The SAME preamble standard requires 8-16 repetitions of 0xAB (decimal 171) for synchronization.
const SAME_PREAMBLE_CHAR = String.fromCharCode(0xAB);
const SAME_PREAMBLE = SAME_PREAMBLE_CHAR.repeat(10); // Using 10 cycles as common practice

// --- Firebase/Auth/API Key Setup (Required for Canvas Environment) ---
const apiKey = ""; // API Key for Gemini API, left blank for Canvas environment injection.
const ttsModel = "gemini-2.5-flash-preview-tts";
const ttsApiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${ttsModel}:generateContent?key=${apiKey}`;

// --- UI Update Helpers ---
const statusIds = ['status-h1', 'status-d1', 'status-h2', 'status-d2', 'status-h3', 'status-tone', 'status-message', 'status-e1', 'status-d3', 'status-e2', 'status-d4', 'status-e3'];

let audioContext;
let isPlaying = false;

/**
 * Updates the visual status bar to highlight the current playing part.
 * @param {string | null} currentId ID of the part currently playing (e.g., 'h1', 'd1'). Pass null to reset.
 */
function updatePlaybackStatus(currentId) {
    statusIds.forEach(id => {
        const element = document.getElementById(id);
        if (element) {
            element.classList.remove('playing', 'completed');
            
            // Check if the current element's base ID matches the playing ID (e.g., 'status-h1' vs 'h1')
            const baseId = id.replace('status-', '');

            if (baseId.includes(currentId)) {
                    element.classList.add('playing');
            }
            
            // Determine index for completion check
            const currentIndex = statusIds.findIndex(i => i.includes(currentId));
            const elementIndex = statusIds.indexOf(id);

            if (currentId === null) {
                // Special case: sequence finished. Mark all as completed.
                element.classList.add('completed');
                element.classList.remove('playing'); 
            } else if (elementIndex < currentIndex) {
                // Mark preceding elements as completed
                element.classList.add('completed');
            }
        }
    });

    if (currentId === null) {
        // If finished, briefly show "Completed" then reset all
        setTimeout(() => {
            statusIds.forEach(id => {
                const element = document.getElementById(id);
                if (element) {
                    element.classList.remove('completed');
                    element.classList.add('border-gray-400', 'text-gray-600');
                    element.classList.remove('playing');
                }
            });
        }, 1000);
    }
}

function updateSamePreview() {
    const originator = document.getElementById('originator').value;
    const event = document.getElementById('event').value;
    const location = document.getElementById('location').value;
    const duration = document.getElementById('duration').value;
    const emitter = document.getElementById('emitter').value.toUpperCase();

    // Get current UTC time for TTTT
    const now = new Date();
    const utcHours = String(now.getUTCHours()).padStart(2, '0');
    const utcMinutes = String(now.getUTCMinutes()).padStart(2, '0');
    const timeCode = utcHours + utcMinutes;

    const sameString = `ZCZC-${originator}-${event}-${location}+${duration}-${timeCode}-${emitter}-`;
    document.getElementById('same-preview').textContent = sameString;
    return { sameString, timeCode };
}

document.getElementById('originator').addEventListener('change', updateSamePreview);
document.getElementById('event').addEventListener('change', updateSamePreview);
document.getElementById('location').addEventListener('input', updateSamePreview);
document.getElementById('duration').addEventListener('input', updateSamePreview);
document.getElementById('emitter').addEventListener('input', updateSamePreview);

window.onload = () => {
        updateSamePreview(); // Initial setup of the preview
};

function setPlayingState(loading, error = null) {
    isPlaying = loading;
    const button = document.getElementById('generate-button');
    const iconPlay = document.getElementById('button-icon-play');
    const iconLoading = document.getElementById('button-icon-loading');
    const errorMessage = document.getElementById('error-message');

    button.disabled = loading;
    iconPlay.classList.toggle('hidden', loading);
    iconLoading.classList.toggle('hidden', !loading);

    errorMessage.textContent = error || '';
    errorMessage.classList.toggle('hidden', !error);
    
    // If starting playback, clear any previous 'completed' status
    if (loading) {
        updatePlaybackStatus('reset');
    }
}

// --- Audio Buffer Generation Functions (Omitted for brevity, but exist in file) ---

/**
 * Converts a base64 string of PCM audio data to an ArrayBuffer.
 */
function base64ToArrayBuffer(base64) {
    const binaryString = atob(base64);
    const len = binaryString.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
        bytes[i] = binaryString.charCodeAt(i);
    }
    return bytes.buffer;
}

/**
 * Converts 16-bit signed PCM audio data to a WAV Blob.
 */
function pcmToWav(pcm16, sampleRate) {
    const numChannels = 1;
    const bitsPerSample = 16;
    const byteRate = sampleRate * numChannels * (bitsPerSample / 8);
    const blockAlign = numChannels * (bitsPerSample / 8);
    const numSamples = pcm16.length;
    const dataSize = numSamples * 2; 

    const buffer = new ArrayBuffer(44 + dataSize);
    const view = new DataView(buffer);

    /* RIFF header setup... */
    view.setUint32(0, 0x52494646, false); 
    view.setUint32(4, 36 + dataSize, true); 
    view.setUint32(8, 0x57415645, false); 
    view.setUint32(12, 0x666d7420, false); 
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, numChannels, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, byteRate, true);
    view.setUint16(32, blockAlign, true);
    view.setUint16(34, bitsPerSample, true);
    view.setUint32(36, 0x64617461, false); 
    view.setUint32(40, dataSize, true);

    // Write PCM data
    let offset = 44;
    for (let i = 0; i < numSamples; i++) {
        view.setInt16(offset, pcm16[i], true);
        offset += 2;
    }

    return new Blob([buffer], { type: 'audio/wav' });
}


/**
 * Fetches audio data for the alert message using the Gemini TTS API.
 */
async function fetchMessageAudio(text, retryCount = 0) {
    const payload = {
        contents: [{
            parts: [{ text: text }]
        }],
        generationConfig: {
            responseModalities: ["AUDIO"],
            speechConfig: {
                voiceConfig: {
                    prebuiltVoiceConfig: { voiceName: "Charon" }
                }
            }
        },
        model: ttsModel
    };

    const maxRetries = 5;
    const delay = Math.pow(2, retryCount) * 1000;

    try {
        const response = await fetch(ttsApiUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });

        if (!response.ok) {
            const errorBody = await response.json();
            throw new Error(`TTS API failed: ${response.status} - ${errorBody.error?.message || 'Unknown error'}`);
        }

        const result = await response.json();
        const part = result?.candidates?.[0]?.content?.parts?.[0];
        const audioData = part?.inlineData?.data;
        const mimeType = part?.inlineData?.mimeType;

        if (audioData && mimeType && mimeType.startsWith("audio/L16")) {
            const sampleRateMatch = mimeType.match(/rate=(\d+)/);
            const sampleRate = sampleRateMatch ? parseInt(sampleRateMatch[1], 10) : AUDIO_SAMPLE_RATE;

            const pcmData = base64ToArrayBuffer(audioData);
            const pcm16 = new Int16Array(pcmData);
            const wavBlob = pcmToWav(pcm16, sampleRate);
            const audioUrl = URL.createObjectURL(wavBlob);

            return audioUrl;
        } else {
            throw new Error("Invalid audio data or MIME type received from TTS API.");
        }

    } catch (error) {
        if (retryCount < maxRetries) {
            console.warn(`TTS fetch failed (attempt ${retryCount + 1}). Retrying in ${delay / 1000}s...`);
            await new Promise(resolve => setTimeout(resolve, delay));
            return fetchMessageAudio(text, retryCount + 1);
        } else {
            console.error("Failed to fetch TTS audio after multiple retries.", error);
            throw new Error("Could not generate alert message audio.");
        }
    }
}


/**
 * Generates the EAS Attention Signal (853/960 Hz tones)
 */
function generateAttentionSignal(durationSeconds, context) {
    const buffer = context.createBuffer(1, context.sampleRate * durationSeconds, context.sampleRate);
    const data = buffer.getChannelData(0);
    const sampleRate = context.sampleRate;

    let phase853 = 0;
    let phase960 = 0;

    for (let i = 0; i < data.length; i++) {
        // Generate sine waves for 853 Hz and 960 Hz
        const sample853 = Math.sin(phase853);
        const sample960 = Math.sin(phase960);

        // Add them together (0.5 amplitude each for total max amplitude of 1.0)
        data[i] = 0.5 * sample853 + 0.5 * sample960;

        // Advance phases
        phase853 += 2 * Math.PI * 853 / sampleRate;
        phase960 += 2 * Math.PI * 960 / sampleRate;
    }
    return buffer;
}

/**
 * Generates a silent audio buffer for a given duration.
 */
function generateSilenceBuffer(durationSeconds, context) {
    return context.createBuffer(1, context.sampleRate * durationSeconds, context.sampleRate);
}


/**
 * Generates FSK audio buffer for a given SAME string (Header or EOM).
 */
function generateFSK(dataString, context) {
    const sampleRate = context.sampleRate;
    const totalSamples = Math.ceil(dataString.length * EAS_CHAR_DURATION * sampleRate);
    const buffer = context.createBuffer(1, totalSamples, sampleRate);
    const data = buffer.getChannelData(0);
    let sampleIndex = 0;
    let phase = 0;

    const encodeChar = (char, buffer, startSample) => {
        const ascii = char.charCodeAt(0);
        let dataBits = [];
        for (let i = 0; i < 8; i++) {
            dataBits.push((ascii >> i) & 1);
        }
        const fullBits = [0, ...dataBits, 1, 1]; // Start (0) + Data (8) + Stop (1.5)

        for (let i = 0; i < fullBits.length; i++) {
            const bit = fullBits[i];
            const freq = bit === 1 ? EAS_TONE_MARK : EAS_TONE_SPACE;
            let duration = EAS_BIT_DURATION;
            if (i === fullBits.length - 1) { duration = EAS_BIT_DURATION * 0.5; }

            const bitSamples = Math.round(duration * sampleRate);
            const endSample = Math.min(startSample + bitSamples, buffer.length);

            for (let j = startSample; j < endSample; j++) {
                buffer[j] = Math.sin(phase) * 0.8;
                phase += 2 * Math.PI * freq / sampleRate;
            }
            startSample += bitSamples;
        }
        return startSample;
    };

    for (let i = 0; i < dataString.length; i++) {
        sampleIndex = encodeChar(dataString[i], data, sampleIndex);
    }
    return buffer;
}


/**
 * Main function to handle the entire EAS sequence generation and playback.
 */
async function handleGenerationAndPlay() {
    if (isPlaying) return;

    // 1. Setup
    setPlayingState(true);
    const sameData = updateSamePreview();
    const sameHeaderString = sameData.sameString;
    const messageText = document.getElementById('message-text').value;
    const delayDuration = 1.0; 
    const headerStatusIds = ['h1', 'd1', 'h2', 'd2', 'h3'];
    const eomStatusIds = ['e1', 'd3', 'e2', 'd4', 'e3'];
    
    try {
        if (!audioContext || audioContext.state === 'closed') {
            audioContext = new (window.AudioContext || window.webkitAudioContext)({
                sampleRate: AUDIO_SAMPLE_RATE
            });
        }
        if (audioContext.state === 'suspended') {
            await audioContext.resume();
        }

        // --- Prepend Preamble to the SAME Header String ---
        const fullHeaderString = SAME_PREAMBLE + sameHeaderString;
        // --------------------------------------------------------

        // 2. Fetch TTS Audio (Parallel Fetch)
        const messageAudioUrl = await fetchMessageAudio(messageText);

        // 3. Generate Local EAS Tones
        const headerFSKBuffer = generateFSK(fullHeaderString, audioContext);
        const asBuffer = generateAttentionSignal(8.0, audioContext); 
        const eomFSKBuffer = generateFSK("NNNN", audioContext); 
        const silenceBuffer = generateSilenceBuffer(delayDuration, audioContext);

        // 4. Decode TTS Audio URL into Buffer
        const messageResponse = await fetch(messageAudioUrl);
        const messageArrayBuffer = await messageResponse.arrayBuffer();
        const messageBuffer = await audioContext.decodeAudioData(messageArrayBuffer);

        // 5. Sequence and Playback (with Status Updates)
        let currentTime = audioContext.currentTime;
        let nextStatusTime = 0; // Relative time from the start of the sequence
        const numRepeats = 3;

        // --- Helper to schedule status updates ---
        const scheduleStatusUpdate = (id, delaySeconds) => {
            setTimeout(() => updatePlaybackStatus(id), delaySeconds * 1000);
        };
        
        // --- Part 1: SAME Header FSK (3x with 1.0s delay) ---
        const headerDuration = headerFSKBuffer.duration;
        let statusIndex = 0;

        for (let i = 0; i < numRepeats; i++) {
            // 1a. Schedule Status for Header
            scheduleStatusUpdate(headerStatusIds[statusIndex], nextStatusTime);

            // 1b. Play Header
            const headerSource = audioContext.createBufferSource();
            headerSource.buffer = headerFSKBuffer;
            headerSource.connect(audioContext.destination);
            headerSource.start(currentTime);
            currentTime += headerDuration;
            nextStatusTime += headerDuration;
            statusIndex++;

            // 1c. Insert Delay (Silence)
            if (i < numRepeats - 1) {
                // Schedule Status for Delay
                scheduleStatusUpdate(headerStatusIds[statusIndex], nextStatusTime);

                // Play Delay
                const silenceSource = audioContext.createBufferSource();
                silenceSource.buffer = silenceBuffer;
                silenceSource.connect(audioContext.destination);
                silenceSource.start(currentTime);
                currentTime += silenceBuffer.duration;
                nextStatusTime += silenceBuffer.duration;
                statusIndex++;
            }
        }

        // --- Part 2: Attention Signal (8 seconds) ---
        scheduleStatusUpdate('tone', nextStatusTime);
        const asDuration = asBuffer.duration;
        const asSource = audioContext.createBufferSource();
        asSource.buffer = asBuffer;
        asSource.connect(audioContext.destination);
        asSource.start(currentTime);
        currentTime += asDuration;
        nextStatusTime += asDuration;

        // --- Part 3: Message TTS ---
        scheduleStatusUpdate('message', nextStatusTime);
        const messageDuration = messageBuffer.duration;
        const messageSource = audioContext.createBufferSource();
        messageSource.buffer = messageBuffer;
        messageSource.connect(audioContext.destination);
        messageSource.start(currentTime);
        currentTime += messageDuration;
        nextStatusTime += messageDuration;

        // --- Part 4: End of Message (EOM) FSK (3x with 1.0s delay) ---
        const eomDuration = eomFSKBuffer.duration;
        statusIndex = 0; 
        
        for (let i = 0; i < numRepeats; i++) {
            // 4a. Schedule Status for EOM
            scheduleStatusUpdate(eomStatusIds[statusIndex], nextStatusTime);

            // 4b. Play EOM
            const eomSource = audioContext.createBufferSource();
            eomSource.buffer = eomFSKBuffer;
            eomSource.connect(audioContext.destination);
            eomSource.start(currentTime);
            currentTime += eomDuration;
            nextStatusTime += eomDuration;
            statusIndex++;

            // 4c. Insert Delay (Silence)
            if (i < numRepeats - 1) {
                // Schedule Status for Delay
                scheduleStatusUpdate(eomStatusIds[statusIndex], nextStatusTime);

                // Play Delay
                const silenceSource = audioContext.createBufferSource();
                silenceSource.buffer = silenceBuffer;
                silenceSource.connect(audioContext.destination);
                silenceSource.start(currentTime);
                currentTime += silenceBuffer.duration;
                nextStatusTime += silenceBuffer.duration;
                statusIndex++;
            }
        }

        // 6. Final Cleanup
        const totalDuration = currentTime - audioContext.currentTime;
        // Schedule final cleanup and status reset
        setTimeout(() => {
            setPlayingState(false);
            updatePlaybackStatus(null); 
        }, totalDuration * 1000);
        
    } catch (error) {
        console.error("EAS Generation Error:", error);
        setPlayingState(false, error.message);
        updatePlaybackStatus('reset'); 
    }
}