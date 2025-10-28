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

// --- UI Update Helpers ---
const statusIds = ['status-h1', 'status-d1', 'status-h2', 'status-d2', 'status-h3', 'status-tone', 'status-e1', 'status-d3', 'status-e2', 'status-d4', 'status-e3', 'status-message']; 
const originalStatusTexts = {}; // Store original text content
const encodedTextsCache = {}; // Cache to store the HEX/Tone text to display upon completion

let audioContext;
let isPlaying = false;

/**
 * Converts a string into a human-readable display string, using
 * the character itself if it is printable ASCII, or its 0xHEX byte 
 * notation otherwise.
 * @param {string} str The input string (e.g., SAME_PREAMBLE + Header).
 * @returns {string} The display string (e.g., "[0xAB] [0xAB] ZCZC-O-E-L+D-T-E-").
 */
function convertToHexDisplay(str) {
    let output = [];
    for(let i = 0; i < str.length; i++) {
        const charCode = str.charCodeAt(i);
        
        // Check if the character is a printable ASCII character (Space through Tilde)
        if (charCode >= 32 && charCode <= 126) {
            output.push(str[i]);
        } else {
            // Otherwise, display it in [0xHEX] format
            const hex = charCode.toString(16).toUpperCase().padStart(2, '0');
            output.push(`[0x${hex}]`);
        }
    }
    // Join with a space for readability, as the [0xAB] is often a special case
    return output.join(' ').trim();
}

/**
 * Stores the original text content of a status element by its full ID.
 * This is called on load/initial setup.
 */
function storeOriginalStatusText() {
    statusIds.forEach(id => {
        const element = document.getElementById(id);
        if (element) {
            originalStatusTexts[id] = element.textContent;
        }
    });
}

/**
 * Retrieves the original text content for a given base ID (e.g., 'h1').
 */
function getOriginalStatusText(baseId) {
    const fullId = statusIds.find(id => id.replace('status-', '') === baseId);
    return originalStatusTexts[fullId] || baseId; 
}


/**
 * Updates the visual status bar to highlight the current playing part and changes the text.
 * @param {string | null} currentId ID of the part currently playing (e.g., 'h1', 'd1'). Pass null to reset.
 * @param {string | null} encodedText Text to display while playing (only for FSK/Tone).
 */
function updatePlaybackStatus(currentId, encodedText = null) {
    statusIds.forEach(id => {
        const element = document.getElementById(id);
        if (element) {
            element.classList.remove('playing');
            
            // Check if the current element's base ID matches the playing ID (e.g., 'status-h1' vs 'h1')
            const baseId = id.replace('status-', '');

            // 1. Handle Text Reset/Persistence:
            if (currentId !== null && baseId !== currentId && originalStatusTexts[id]) {
                 // Only reset text if a new sequence is starting (via 'reset' or if it's not the current playing element)
                 if (element.classList.contains('completed') === false) {
                     element.textContent = originalStatusTexts[id];
                 }
            }

            if (baseId.includes(currentId)) {
                    element.classList.add('playing');
                    element.classList.remove('completed');
                    // 2. Set Encoded Text for the currently playing element
                    if (encodedText !== null) {
                        element.textContent = encodedText;
                        encodedTextsCache[id] = encodedText; // Cache the encoded text
                    }
            }
            
            // Determine index for completion check
            const currentIndex = statusIds.findIndex(i => i.includes(currentId));
            const elementIndex = statusIds.indexOf(id);

            if (currentId === 'reset') {
                 // Initial cleanup - remove all completion status
                 element.classList.remove('completed');
                 if (originalStatusTexts[id]) element.textContent = originalStatusTexts[id];
                 
            } else if (currentId === null) {
                // **FIX: Sequence finished. Mark all as completed and leave text as the encoded version.**
                element.classList.remove('playing');
                element.classList.add('completed');
                // Persist the encoded text if it was used, otherwise use the original text.
                element.textContent = encodedTextsCache[id] || originalStatusTexts[id];

            } else if (elementIndex < currentIndex) {
                // Mark preceding elements as completed
                element.classList.add('completed');
                element.classList.remove('playing');
                // Ensure text remains encoded/correct upon completion
                element.textContent = encodedTextsCache[id] || originalStatusTexts[id];
            }
        }
    });

    if (currentId === null) {
        // If finished, skip the timeout reset so the green/changed text remains.
        setPlayingState(false); // This ensures the button is re-enabled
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
        storeOriginalStatusText(); // Store original texts on load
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

// --- Audio Buffer Generation Functions ---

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
    const delayDuration = 1.0; 
    const headerStatusIds = ['h1', 'd1', 'h2', 'd2', 'h3'];
    const eomStatusIds = ['e1', 'd3', 'e2', 'd4', 'e3'];
    
    // Clear the cache of encoded texts when a new generation starts
    Object.keys(encodedTextsCache).forEach(key => delete encodedTextsCache[key]);
    
    try {
        if (!audioContext || audioContext.state === 'closed') {
            audioContext = new (window.AudioContext || window.webkitAudioContext)({
                sampleRate: AUDIO_SAMPLE_RATE
            });
        }
        if (audioContext.state === 'suspended') {
            await audioContext.resume();
        }

        // --- Prepend Preamble to the SAME Strings ---
        const fullHeaderString = SAME_PREAMBLE + sameHeaderString;
        const fullEomString = SAME_PREAMBLE + "NNNN"; 
        // --------------------------------------------------------

        // 3. Generate Local EAS Tones
        const headerFSKBuffer = generateFSK(fullHeaderString, audioContext);
        const asBuffer = generateAttentionSignal(8.0, audioContext); 
        const silenceBuffer = generateSilenceBuffer(delayDuration, audioContext);
        const eomFSKBuffer = generateFSK(fullEomString, audioContext); 
        
        // Using a placeholder silence buffer for the message step
        const messageBuffer = generateSilenceBuffer(1.0, audioContext); 

        // 5. Sequence and Playback (with Status Updates)
        let currentTime = audioContext.currentTime;
        let nextStatusTime = 0; // Relative time from the start of the sequence
        const numRepeats = 3;
        const encodedDelayText = getOriginalStatusText('d1'); 

        // Convert the strings to the new hybrid display format
        const headerDisplayString = convertToHexDisplay(fullHeaderString);
        const eomDisplayString = convertToHexDisplay(fullEomString);

        // --- Helper to schedule status updates ---
        const scheduleStatusUpdate = (id, delaySeconds, encodedText = null) => {
            setTimeout(() => updatePlaybackStatus(id, encodedText), delaySeconds * 1000);
        };
        
        // --- Part 1: SAME Header FSK (3x with 1.0s delay) ---
        const headerDuration = headerFSKBuffer.duration;
        let statusIndex = 0;

        for (let i = 0; i < numRepeats; i++) {
            // 1a. Schedule Status for Header
            scheduleStatusUpdate(headerStatusIds[statusIndex], nextStatusTime, headerDisplayString);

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
                scheduleStatusUpdate(headerStatusIds[statusIndex], nextStatusTime, encodedDelayText);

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
        // Text to display: The frequency names
        scheduleStatusUpdate('tone', nextStatusTime, getOriginalStatusText('tone'));
        const asDuration = asBuffer.duration;
        const asSource = audioContext.createBufferSource();
        asSource.buffer = asBuffer;
        asSource.connect(audioContext.destination);
        asSource.start(currentTime);
        currentTime += asDuration;
        nextStatusTime += asDuration;

        // --- Part 3: Message TTS (Using placeholder silence) ---
        scheduleStatusUpdate('message', nextStatusTime, getOriginalStatusText('message')); // Using original text
        const messageDuration = messageBuffer.duration;
        const messageSource = audioContext.createBufferSource();
        messageSource.buffer = messageBuffer;
        messageSource.connect(audioContext.destination);
        messageSource.start(currentTime);
        currentTime += messageDuration;
        nextStatusTime += messageDuration;

        // --- Part 4: End of Message (EOM) FSK (Limited to 3 Repetitions) ---
        const eomDuration = eomFSKBuffer.duration;
        statusIndex = 0; 
        
        // Limited to 3 repetitions to match common broadcast practice.
        const eomRepeats = 3; 
        
        for (let i = 0; i < eomRepeats; i++) {
            // 4a. Schedule Status for EOM - Use modulo for status cycling
            scheduleStatusUpdate(eomStatusIds[statusIndex % eomStatusIds.length], nextStatusTime, eomDisplayString);

            // 4b. Play EOM
            const eomSource = audioContext.createBufferSource();
            eomSource.buffer = eomFSKBuffer;
            eomSource.connect(audioContext.destination);
            eomSource.start(currentTime);
            currentTime += eomDuration;
            nextStatusTime += eomDuration;
            statusIndex++;

            // 4c. Insert Delay (Silence)
            if (i < eomRepeats - 1) {
                // Schedule Status for Delay - Use modulo for status cycling
                scheduleStatusUpdate(eomStatusIds[statusIndex % eomStatusIds.length], nextStatusTime, encodedDelayText);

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
        // Schedule final cleanup and status update to permanently complete status
        setTimeout(() => {
            updatePlaybackStatus(null); // Passing null triggers the final completion state
        }, totalDuration * 1000);
        
    } catch (error) {
        console.error("EAS Generation Error:", error);
        setPlayingState(false, error.message);
        updatePlaybackStatus('reset'); 
    }
}