import { characterAudio, characterAudioQueue } from './virtualcharacter.js';
// Connection manager is loaded as a separate script and available globally

// Global variables
var typewriterRunning = false;
var nextNode = 1;
var nextResponse = "";
var conversationHistory = []; // Array to store all messages
var currentStreamingMessageId = null; // ID of currently streaming message
var isFormRendered = false; // Track if form is already rendered

// Frontend connection status tracking
var frontendConnectionStatus = {
    nodeServer: { connected: false, lastCheck: null, lastError: null },
    flaskBackend: { connected: false, lastCheck: null, lastError: null },
    fullChain: { connected: false, lastCheck: null, lastError: null }
};

// Expose test function to global scope for console testing
window.testFrontendConnection = async function() {
    console.log('🧪 Running frontend connection tests...');
    console.log('='.repeat(50));
    
    // Test 1: Frontend -> Node.js
    console.log('\n1️⃣ Testing: Frontend → Node.js Server');
    try {
        const response = await fetch('/Interaction/backend-status');
        if (response.ok) {
            const data = await response.json();
            console.log('✅ Frontend → Node.js: CONNECTED');
            console.log('   Node.js Status:', data);
            
            // Test 2: Node.js -> Flask
            console.log('\n2️⃣ Testing: Node.js → Flask Backend');
            if (data.connected) {
                console.log('✅ Node.js → Flask: CONNECTED');
                console.log('   Flask URL:', data.apiBase);
            } else {
                console.log('❌ Node.js → Flask: DISCONNECTED');
                console.log('   Error:', data.lastError);
                console.log('   Consecutive Failures:', data.consecutiveFailures);
            }
            
            // Test 3: Full chain
            console.log('\n3️⃣ Testing: Full Chain (Frontend → Node.js → Flask)');
            if (data.connected) {
                console.log('✅ Full Chain: WORKING');
            } else {
                console.log('❌ Full Chain: BROKEN');
                console.log('   Issue: Node.js cannot reach Flask backend');
            }
            
            // Test 4: Try actual request
            console.log('\n4️⃣ Testing: Actual Request');
            try {
                const testResponse = await fetch('/Interaction/1', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ userInput: 'test' })
                });
                
                if (testResponse.ok) {
                    console.log('✅ Actual Request: SUCCESS');
                    console.log('   Status:', testResponse.status);
                    console.log('   Content-Type:', testResponse.headers.get('Content-Type'));
                } else {
                    console.log('❌ Actual Request: FAILED');
                    console.log('   Status:', testResponse.status);
                    const errorText = await testResponse.text();
                    console.log('   Error:', errorText);
                }
            } catch (err) {
                console.log('❌ Actual Request: ERROR');
                console.log('   Error:', err.message);
            }
            
        } else {
            console.log('❌ Frontend → Node.js: FAILED');
            console.log('   Status:', response.status);
            const errorText = await response.text();
            console.log('   Error:', errorText);
        }
    } catch (error) {
        console.log('❌ Frontend → Node.js: ERROR');
        console.log('   Error:', error.message);
        console.log('   Type:', error.name);
    }
    
    console.log('\n' + '='.repeat(50));
    console.log('💡 Tip: Visit http://localhost:3000/test for detailed diagnostic page');
    console.log('💡 Current connection status:', frontendConnectionStatus);
    
    return frontendConnectionStatus;
};

// DOM elements
var formContainer = document.getElementById('form-container');
var optionsContainer = document.getElementById('options-container');
var audioContainer = document.getElementById('audio-container');
var startBtn = document.getElementById('start-btn');
var chatBody = document.getElementById('chat-body');

// Function to check frontend-to-backend connections
async function checkFrontendConnections() {
    const timestamp = new Date().toISOString();
    console.log(`[Frontend ${timestamp}] Checking connections...`);
    
    // Check 1: Frontend -> Node.js Server
    try {
        const nodeStatusResponse = await fetch('/Interaction/backend-status', {
            method: 'GET',
            headers: { 'Content-Type': 'application/json' }
        });
        
        if (nodeStatusResponse.ok) {
            const nodeStatus = await nodeStatusResponse.json();
            frontendConnectionStatus.nodeServer = {
                connected: true,
                lastCheck: timestamp,
                lastError: null,
                details: nodeStatus
            };
            console.log(`[Frontend ${timestamp}] ✓ Node.js server connection: OK`);
            console.log(`[Frontend ${timestamp}] Node.js -> Flask status:`, nodeStatus.connected ? 'CONNECTED' : 'DISCONNECTED');
            
            // If Node.js can reach Flask, then full chain is connected
            if (nodeStatus.connected) {
                frontendConnectionStatus.flaskBackend = {
                    connected: true,
                    lastCheck: timestamp,
                    lastError: null
                };
                frontendConnectionStatus.fullChain = {
                    connected: true,
                    lastCheck: timestamp,
                    lastError: null
                };
                console.log(`[Frontend ${timestamp}] ✓ Full chain (Frontend -> Node.js -> Flask): CONNECTED`);
            } else {
                frontendConnectionStatus.flaskBackend = {
                    connected: false,
                    lastCheck: timestamp,
                    lastError: nodeStatus.lastError || 'Node.js cannot reach Flask'
                };
                frontendConnectionStatus.fullChain = {
                    connected: false,
                    lastCheck: timestamp,
                    lastError: `Node.js server is up but cannot reach Flask: ${nodeStatus.lastError}`
                };
                console.warn(`[Frontend ${timestamp}] ✗ Node.js server is up but Flask backend is unreachable`);
            }
        } else {
            throw new Error(`Node.js server returned status ${nodeStatusResponse.status}`);
        }
    } catch (error) {
        frontendConnectionStatus.nodeServer = {
            connected: false,
            lastCheck: timestamp,
            lastError: error.message
        };
        frontendConnectionStatus.fullChain = {
            connected: false,
            lastCheck: timestamp,
            lastError: `Cannot reach Node.js server: ${error.message}`
        };
        console.error(`[Frontend ${timestamp}] ✗ Cannot connect to Node.js server:`, error.message);
    }
    
    // Display connection status in console
    console.log(`[Frontend ${timestamp}] Connection Status Summary:`, {
        'Frontend -> Node.js': frontendConnectionStatus.nodeServer.connected ? '✓ CONNECTED' : '✗ DISCONNECTED',
        'Node.js -> Flask': frontendConnectionStatus.flaskBackend.connected ? '✓ CONNECTED' : '✗ DISCONNECTED',
        'Full Chain': frontendConnectionStatus.fullChain.connected ? '✓ CONNECTED' : '✗ DISCONNECTED'
    });
    
    return frontendConnectionStatus;
}

// Fallback fetch with retry logic (if connection manager not available)
async function fetchWithRetry(url, options = {}, retries = 3) {
    for (let attempt = 0; attempt <= retries; attempt++) {
        try {
            const controller = new AbortController();
            const timeout = setTimeout(() => controller.abort(), 30000);
            
            const response = await fetch(url, {
                ...options,
                signal: controller.signal
            });
            
            clearTimeout(timeout);
            return response;
        } catch (error) {
            if (attempt < retries) {
                const delay = Math.min(1000 * Math.pow(2, attempt), 10000);
                console.warn(`Request failed (attempt ${attempt + 1}/${retries + 1}), retrying in ${delay}ms...`);
                await new Promise(resolve => setTimeout(resolve, delay));
            } else {
                throw error;
            }
        }
    }
}

document.addEventListener('DOMContentLoaded', async (event) => {
    formContainer = document.getElementById('form-container');
    optionsContainer = document.getElementById('options-container');
    audioContainer = document.getElementById('audio-container');
    startBtn = document.getElementById('start-btn');
    chatBody = document.getElementById('chat-body');
    
    typewriterRunning = false;
    nextNode = 1;
    nextResponse = "";
    isFormRendered = false;

    // Initialize connection manager if available
    if (typeof connectionManager !== 'undefined') {
        console.log('[Frontend] Initializing connection manager...');
        try {
            const status = await connectionManager.initialize();
            console.log('[Frontend] Connection status:', status);
            
            if (!status.fullChain.connected) {
                console.warn('⚠️ Backend connection issues detected. Connection manager will retry automatically.');
            }
        } catch (error) {
            console.error('[Frontend] Connection manager initialization failed:', error);
            // Fallback to old connection check
            checkFrontendConnections();
        }
    } else {
        // Fallback to old connection check method
        console.log('[Frontend] Connection manager not available, using fallback method');
        checkFrontendConnections().then(status => {
            if (!status.fullChain.connected) {
                console.warn('⚠️ Backend connection issues detected. Some features may not work.');
                console.warn('Check the console for details.');
            }
        });
        
        // Periodic connection check (every 30 seconds)
        setInterval(() => {
            checkFrontendConnections();
        }, 30000);
    }

    startBtn.addEventListener("click", () => {
        const clickTimestamp = new Date().toISOString();
        console.log("=".repeat(80));
        console.log(`[STEP 1: FRONTEND] Button clicked at ${clickTimestamp}`);
        console.log("=".repeat(80));
        
        startBtn.style.display = "none";
        console.log(`[STEP 1: FRONTEND] Button hidden`);

        // Clear the initial welcome message and start fresh
        clearChat();
        console.log(`[STEP 1: FRONTEND] Chat cleared`);
        
        // Check connections before starting
        console.log(`[STEP 1: FRONTEND] Checking connections...`);
        checkFrontendConnections().then(status => {
            console.log(`[STEP 1: FRONTEND] Connection check result:`, status);
            if (!status.fullChain.connected) {
                console.warn(`[STEP 1: FRONTEND] ⚠️ Connection issue detected!`);
                alert('Warning: Backend connection issue detected. The application may not work properly.\n\n' +
                      'Frontend -> Node.js: ' + (status.nodeServer.connected ? 'Connected' : 'Disconnected') + '\n' +
                      'Node.js -> Flask: ' + (status.flaskBackend.connected ? 'Connected' : 'Disconnected'));
            } else {
                console.log(`[STEP 1: FRONTEND] ✓ All connections OK`);
            }
        });
        
        // Start the stakeholder meeting conversation - Jack will introduce himself first
        const initialMessage = "Hello, thank you for meeting with me today. Let's start by discussing the project scope and requirements.";
        console.log(`[STEP 1: FRONTEND] Calling handleUserInput with:`, {
            nodeId: 1,
            body: { userInput: initialMessage }
        });
        handleUserInput(1, { userInput: initialMessage });
    });
});

// Function to clear chat and reset conversation history
function clearChat() {
    chatBody.innerHTML = '';
    conversationHistory = [];
    currentStreamingMessageId = null;
    isFormRendered = false;
}

// Function to generate unique message ID
function generateMessageId() {
    return 'msg_' + Date.now() + '_' + Math.random().toString(36).substr(2, 9);
}

// Function to add user message to conversation
function addUserMessage(text) {
    const messageId = generateMessageId();
    const message = {
        id: messageId,
        type: 'user',
        content: text,
        timestamp: new Date(),
        isComplete: true
    };
    
    conversationHistory.push(message);
    displayMessage(message);
    scrollChatToBottom();
    
    return messageId;
}

// Function to add agent message to conversation
function addAgentMessage(text, useTypewriter = true) {
    const messageId = generateMessageId();
    const message = {
        id: messageId,
        type: 'agent',
        content: text,
        timestamp: new Date(),
        isComplete: !useTypewriter
    };
    
    conversationHistory.push(message);
    
    if (useTypewriter) {
        displayMessage({...message, content: ''}); // Start with empty content
        startTypewriterEffect(text, messageId);
    } else {
        displayMessage(message);
    }
    
    scrollChatToBottom();
    return messageId;
}

// Function to start streaming agent message
function startStreamingAgentMessage() {
    const messageId = generateMessageId();
    const message = {
        id: messageId,
        type: 'agent',
        content: '',
        timestamp: new Date(),
        isComplete: false,
        isStreaming: true
    };
    
    conversationHistory.push(message);
    displayMessage(message);
    currentStreamingMessageId = messageId;
    scrollChatToBottom();
    
    console.log('🚀 Started streaming message with ID:', messageId);
    return messageId;
}

// Function to update streaming message content
function updateStreamingMessage(text) {
    if (!currentStreamingMessageId) return;
    
    console.log('🔄 updateStreamingMessage called with text length:', text.length);
    
    // Find message in history
    const messageIndex = conversationHistory.findIndex(msg => msg.id === currentStreamingMessageId);
    if (messageIndex === -1) return;
    
    // Update message content
    conversationHistory[messageIndex].content = text;
    
    // Update DOM element directly without typewriter effect during streaming
    const messageElement = document.getElementById(currentStreamingMessageId);
    if (messageElement) {
        const contentElement = messageElement.querySelector('.message-content');
        if (contentElement) {
            contentElement.textContent = text;
            console.log('✅ DOM updated with text length:', text.length);
            scrollChatToBottom();
        }
    }
}

// Function to finalize streaming message
function finalizeStreamingMessage(finalText) {
    if (!currentStreamingMessageId) return;
    
    console.log('🏁 finalizeStreamingMessage called with text length:', finalText.length);
    console.log('🏁 Final text:', finalText);
    
    // Find message in history
    const messageIndex = conversationHistory.findIndex(msg => msg.id === currentStreamingMessageId);
    if (messageIndex === -1) return;
    
    // Update message
    conversationHistory[messageIndex].content = finalText;
    conversationHistory[messageIndex].isComplete = true;
    conversationHistory[messageIndex].isStreaming = false;
    
    // Update DOM element
    const messageElement = document.getElementById(currentStreamingMessageId);
    if (messageElement) {
        messageElement.classList.remove('streaming');
        const contentElement = messageElement.querySelector('.message-content');
        if (contentElement) {
            contentElement.textContent = finalText;
            console.log('✅ Final DOM updated with text length:', finalText.length);
        }
    }
    
    currentStreamingMessageId = null;
    scrollChatToBottom();
}

// Function to display a message in the chat
function displayMessage(message) {
    const messageElement = document.createElement('div');
    messageElement.className = `message ${message.type}`;
    messageElement.id = message.id;
    
    if (message.isStreaming) {
        messageElement.classList.add('streaming');
    }
    
    // Create message content
    const contentElement = document.createElement('div');
    contentElement.className = 'message-content';
    contentElement.textContent = message.content;
    
    // Create timestamp
    const timestampElement = document.createElement('div');
    timestampElement.className = 'message-timestamp';
    timestampElement.textContent = formatTimestamp(message.timestamp);
    
    messageElement.appendChild(contentElement);
    messageElement.appendChild(timestampElement);
    
    chatBody.appendChild(messageElement);
    
    return messageElement;
}

// Function to format timestamp
function formatTimestamp(date) {
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

// Function to start typewriter effect
function startTypewriterEffect(text, messageId, isUpdate = false) {
    const messageElement = document.getElementById(messageId);
    if (!messageElement) return;
    
    const contentElement = messageElement.querySelector('.message-content');
    if (!contentElement) return;
    
    // Cancel any existing typewriter effect
    typewriterRunning = false;
    
    // Start new typewriter effect
    typewriterRunning = true;
    let i = isUpdate ? contentElement.textContent.length : 0;
    
    function typeWriter() {
        if (!typewriterRunning) {
            contentElement.textContent = text;
            return;
        }
        
        if (i < text.length) {
            contentElement.textContent = text.substring(0, i + 1);
            i++;
            
            if (i % 5 === 0) {
                scrollChatToBottom();
            }
            
            setTimeout(typeWriter, 20);
        } else {
            typewriterRunning = false;
            scrollChatToBottom();
        }
    }
    
    typeWriter();
}

// Function to cancel typewriter effect
function cancelTypewriterEffect() {
    typewriterRunning = false;
}

// Function to scroll chat to bottom
function scrollChatToBottom() {
    if (chatBody) {
        chatBody.scrollTop = chatBody.scrollHeight;
    }
}

// Main function to handle user input with robust connection handling
async function handleUserInput(nodeId, body) {
    const requestTimestamp = new Date().toISOString();
    console.log("=".repeat(80));
    console.log(`[STEP 2: FRONTEND] handleUserInput called at ${requestTimestamp}`);
    console.log(`[STEP 2: FRONTEND] Request details:`, {
        nodeId: nodeId,
        url: `/Interaction/${nodeId}`,
        body: body,
        bodyStringified: JSON.stringify(body)
    });
    
    let response;
    
    try {
        const requestUrl = `/Interaction/${nodeId}`;
        const requestOptions = {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body)
        };
        
        console.log(`[STEP 2: FRONTEND] Preparing to send request...`);
        console.log(`[STEP 2: FRONTEND] URL: ${requestUrl}`);
        console.log(`[STEP 2: FRONTEND] Options:`, requestOptions);
        
        // Use connection manager for robust request handling
        if (typeof connectionManager !== 'undefined') {
            console.log(`[STEP 2: FRONTEND] Using connection manager`);
            response = await connectionManager.request(requestUrl, requestOptions);
        } else {
            console.log(`[STEP 2: FRONTEND] Using fallback fetchWithRetry`);
            response = await fetchWithRetry(requestUrl, requestOptions);
        }
        
        console.log(`[STEP 2: FRONTEND] ✓ Response received!`);
        console.log(`[STEP 2: FRONTEND] Response status: ${response.status} ${response.statusText}`);
        console.log(`[STEP 2: FRONTEND] Response headers:`, Object.fromEntries(response.headers.entries()));
        console.log(`[STEP 2: FRONTEND] Response ok: ${response.ok}`);

        if (!response.ok) {
            const errorText = await response.text();
            console.error("=".repeat(80));
            console.error(`[STEP 2: FRONTEND] ❌ ERROR: Response not OK!`);
            console.error(`[STEP 2: FRONTEND] Status: ${response.status} ${response.statusText}`);
            console.error(`[STEP 2: FRONTEND] Error text:`, errorText);
            console.error("=".repeat(80));
            
            // Update connection status on error
            if (typeof frontendConnectionStatus !== 'undefined') {
                frontendConnectionStatus.nodeServer.connected = false;
                frontendConnectionStatus.nodeServer.lastError = `HTTP ${response.status}: ${response.statusText}`;
                frontendConnectionStatus.fullChain.connected = false;
            }
            
            // Show user-friendly error
            alert(`Connection error: ${response.statusText}\n\nPlease check if the server is running.`);
            return;
        }
        
        // Update connection status on success
        if (typeof frontendConnectionStatus !== 'undefined' && !frontendConnectionStatus.nodeServer.connected) {
            frontendConnectionStatus.nodeServer.connected = true;
            frontendConnectionStatus.nodeServer.lastError = null;
            console.log(`[STEP 2: FRONTEND] ✓ Connection to Node.js server restored`);
        }
        
    } catch (error) {
        console.error("=".repeat(80));
        console.error(`[STEP 2: FRONTEND] ❌ EXCEPTION CAUGHT!`);
        console.error(`[STEP 2: FRONTEND] Error message: ${error.message}`);
        console.error(`[STEP 2: FRONTEND] Error type: ${error.name}`);
        console.error(`[STEP 2: FRONTEND] Error stack:`, error.stack);
        console.error("=".repeat(80));
        
        // Update connection status on network error
        if (typeof frontendConnectionStatus !== 'undefined') {
            frontendConnectionStatus.nodeServer.connected = false;
            frontendConnectionStatus.nodeServer.lastError = error.message;
            frontendConnectionStatus.fullChain.connected = false;
        }
        
        alert(`Network error: ${error.message}\n\nPlease check your connection and ensure the server is running.`);
        return;
    }

    console.log(`[STEP 2: FRONTEND] Processing response...`);
    const contentType = response.headers.get('Content-Type');
    console.log(`[STEP 2: FRONTEND] Content-Type: ${contentType}`);

    // Handle streamed response
    if (contentType && contentType.includes('application/json; charset=utf-8')) {
        console.log(`[STEP 2: FRONTEND] ✓ Detected streamed response, starting to read...`);
        
        const reader = response.body.getReader();
        await handleStreamedResponse(reader);
    } else {
        console.error("=".repeat(80));
        console.error(`[STEP 2: FRONTEND] ❌ ERROR: Unknown response type!`);
        console.error(`[STEP 2: FRONTEND] Content-Type: ${contentType}`);
        console.error(`[STEP 2: FRONTEND] Expected: application/json; charset=utf-8`);
        console.error("=".repeat(80));
    }
}

// Function to handle streamed response - FIXED: Process dialogue regardless of audio
async function handleStreamedResponse(reader) {
    const streamTimestamp = new Date().toISOString();
    console.log("=".repeat(80));
    console.log(`[STEP 3: FRONTEND] handleStreamedResponse started at ${streamTimestamp}`);
    console.log("=".repeat(80));
    
    const decoder = new TextDecoder();
    let partialData = '';
    let isFirstChunk = true;
    let streamingMessageId = null;
    let completeDialogue = ''; // Track the complete dialogue
    let inputData = null;
    let optionsData = null;
    let chunkCount = 0;

    while (true) {
        console.log(`[STEP 3: FRONTEND] Reading chunk ${chunkCount + 1}...`);
        const { value, done } = await reader.read();
        console.log(`[STEP 3: FRONTEND] Chunk ${chunkCount + 1} read - done: ${done}, value length: ${value ? value.length : 0}`);

        if (done) {
            console.log("=".repeat(80));
            console.log(`[STEP 3: FRONTEND] 🏁 Stream completed!`);
            console.log(`[STEP 3: FRONTEND] Total chunks processed: ${chunkCount}`);
            console.log(`[STEP 3: FRONTEND] Final complete dialogue length: ${completeDialogue.length}`);
            console.log(`[STEP 3: FRONTEND] Final complete dialogue: ${completeDialogue.substring(0, 200)}...`);
            console.log("=".repeat(80));
            
            // Finalize streaming message with complete dialogue
            if (streamingMessageId && completeDialogue) {
                finalizeStreamingMessage(completeDialogue);
            }
            
            // Render form and options after streaming is complete
            if (inputData) {
                renderInput(inputData.input, inputData.wholeDialogue);
            }
            if (optionsData) {
                renderOptions(optionsData.options, optionsData.wholeDialogue);
            }
            
            break;
        }

        partialData += decoder.decode(value, { stream: true });

        // Process each complete JSON chunk
        let boundaryIndex;
        while ((boundaryIndex = partialData.indexOf('\n')) !== -1) {
            const chunk = partialData.slice(0, boundaryIndex).trim();
            partialData = partialData.slice(boundaryIndex + 1);

            if (chunk) {
                try {
                    chunkCount++;
                    console.log(`[STEP 3: FRONTEND] Parsing chunk ${chunkCount}...`);
                    console.log(`[STEP 3: FRONTEND] Chunk length: ${chunk.length}`);
                    console.log(`[STEP 3: FRONTEND] Chunk preview: ${chunk.substring(0, 200)}...`);
                    
                    const data = JSON.parse(chunk);
                    console.log(`[STEP 3: FRONTEND] ✓ Chunk ${chunkCount} parsed successfully`);
                    console.log(`[STEP 3: FRONTEND] Chunk ${chunkCount} data:`, {
                        type: data.type,
                        hasAudio: !!data.audio,
                        hasDialogue: !!data.dialogue,
                        hasWholeDialogue: !!data.wholeDialogue,
                        dialogueLength: data.dialogue ? data.dialogue.length : 0,
                        wholeDialogueLength: data.wholeDialogue ? data.wholeDialogue.length : 0,
                        hasInput: !!data.input,
                        hasOptions: !!data.options
                    });

                    // FIXED: Process dialogue regardless of audio presence
                    let textToDisplay = '';
                    
                    // Use wholeDialogue if available, fallback to dialogue
                    if (data.wholeDialogue && data.wholeDialogue.trim()) {
                        textToDisplay = data.wholeDialogue;
                        console.log('🎯 Using wholeDialogue:', textToDisplay.substring(0, 100) + '...');
                    } else if (data.dialogue && data.dialogue.trim()) {
                        textToDisplay = data.dialogue;
                        console.log('🎯 Using dialogue:', textToDisplay.substring(0, 100) + '...');
                    }
                    
                    if (textToDisplay) {
                        // Update complete dialogue if we have longer/better text
                        if (textToDisplay.length > completeDialogue.length) {
                            completeDialogue = textToDisplay;
                        }
                        
                        // Start streaming message on first chunk with content
                        if (isFirstChunk) {
                            streamingMessageId = startStreamingAgentMessage();
                            isFirstChunk = false;
                        }
                        
                        // Update streaming message with complete dialogue
                        if (streamingMessageId) {
                            updateStreamingMessage(completeDialogue);
                        }
                    }
                    
                    // Handle audio separately if present
                    if (data.audio && data.audio.audioBase64) {
                        const audioData = await parseAudio(data.audio, null);
                        characterAudioQueue(audioData, null);
                    }
                    
                    // Store input and options data for later rendering
                    if (data.input) {
                        inputData = { input: data.input, wholeDialogue: data.wholeDialogue || completeDialogue };
                    }
                    if (data.options) {
                        optionsData = { options: data.options, wholeDialogue: data.wholeDialogue || completeDialogue };
                    }
                } catch (e) {
                    console.error("=".repeat(80));
                    console.error(`[STEP 3: FRONTEND] ❌ ERROR parsing JSON chunk ${chunkCount}!`);
                    console.error(`[STEP 3: FRONTEND] Error:`, e);
                    console.error(`[STEP 3: FRONTEND] Chunk that failed:`, chunk);
                    console.error("=".repeat(80));
                }
            }
        }
    }
}

// Audio parsing function (unchanged)
async function parseAudio(audio, emoji) {
    console.log("parseAudio called with audio and emoji:", { audio, emoji });

    try {
        const base64Audio = audio.audioBase64;
        const arrayBuffer = await fetch(`data:audio/wav;base64,${base64Audio}`)
            .then(response => response.arrayBuffer());
        console.log("Audio decoded into ArrayBuffer.");

        const audioContext = new AudioContext();
        console.log("AudioContext created.");

        const audioBuffer = await audioContext.decodeAudioData(arrayBuffer);
        console.log("AudioBuffer decoded:", audioBuffer);

        const audioWithWav = {
            ...audio,
            audio: audioBuffer,
            sampleRate: audioBuffer.sampleRate,
        };

        return audioWithWav;
    } catch (error) {
        console.error("Error decoding audio data:", error);
        throw error;
    }
}

// Function to render input form
function renderInput(input, wholeDialogue, url = null) {
    // Only clear and re-render if not already rendered or if input has changed
    if (!isFormRendered || formContainer.innerHTML === '') {
        formContainer.innerHTML = '';
        const container = document.querySelector('.container');

        if (input) {
            container.classList.remove('no-form');

            const inputElement = document.createElement('textarea');
            inputElement.classList.add('large-text');
            inputElement.placeholder = 'Type your response here...';

            const buttonWrapper = document.createElement('div');
            buttonWrapper.className = 'form-button-wrapper';

            const submitButton = document.createElement('button');
            submitButton.className = 'game-button';
            submitButton.innerText = 'Send';

            const loadingSpinner = document.createElement('div');
            loadingSpinner.className = 'loading-spinner';
            loadingSpinner.style.display = 'none';

            submitButton.addEventListener('click', () => {
                if (inputElement.value.trim() !== "") {
                    // Cancel any ongoing typewriter effect
                    cancelTypewriterEffect();
                    
                    // Finalize any streaming message
                    if (currentStreamingMessageId) {
                        const message = conversationHistory.find(msg => msg.id === currentStreamingMessageId);
                        if (message) {
                            finalizeStreamingMessage(message.content);
                        }
                    }

                    // Add user message to conversation history
                    addUserMessage(inputElement.value.trim());

                    // Disable input and show loading
                    var inputElementValue = inputElement.value;
                    inputElement.disabled = true;
                    submitButton.disabled = true;
                    submitButton.style.display = 'none';
                    loadingSpinner.style.display = 'inline-block';
                    
                    // Clear form rendered flag so it can be re-rendered
                    isFormRendered = false;
                    
                    nextNode = input.nextNode;
                    nextResponse = inputElementValue;
                    
                    // Send response
                    handleUserInput(nextNode, { alexInput: wholeDialogue, userInput: inputElementValue });
                } else {
                    alert("Please enter a response.");
                }
            });

            // Enter key listener
            inputElement.addEventListener('keypress', (e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    submitButton.click();
                }
            });

            buttonWrapper.appendChild(submitButton);
            buttonWrapper.appendChild(loadingSpinner);

            formContainer.appendChild(inputElement);
            formContainer.appendChild(buttonWrapper);
            
            isFormRendered = true;
        } else {
            container.classList.add('no-form');
        }
    }
}

// Function to render options
function renderOptions(options, wholeDialogue, url) {
    optionsContainer.innerHTML = '';

    if (options && options.length > 0) {
        const isSingleOption = options.length === 1;

        options.forEach(option => {
            const button = document.createElement('button');
            button.className = isSingleOption || option.optionText === "I'd like to move onto the next topic of the conversation"
                ? "move-button"
                : "game-button";
            button.innerText = option.optionText;
            button.style.margin = "0.5em";

            button.addEventListener('click', () => {
                // Cancel any ongoing typewriter effect
                cancelTypewriterEffect();
                
                // Finalize any streaming message
                if (currentStreamingMessageId) {
                    const message = conversationHistory.find(msg => msg.id === currentStreamingMessageId);
                    if (message) {
                        finalizeStreamingMessage(message.content);
                    }
                }
                
                // Add user message to conversation history
                addUserMessage(option.optionText);
                
                // Disable inputs
                const inputElement = document.querySelector('.large-text');
                const sendButton = document.querySelector('.game-button');
                if (inputElement) inputElement.disabled = true;
                if (sendButton) sendButton.disabled = true;

                // Clear options and show loading
                optionsContainer.innerHTML = '';
                
                // Clear form rendered flag so it can be re-rendered
                isFormRendered = false;

                const loadingSpinner = document.createElement('div');
                loadingSpinner.className = 'loading-spinner';
                loadingSpinner.style.display = 'inline-block';
                optionsContainer.appendChild(loadingSpinner);

                const additionalData = {
                    alexInput: wholeDialogue,
                    userInput: option.optionText
                };
                handleUserInput(option.nextNode, additionalData);
            });

            optionsContainer.appendChild(button);
        });
    }
}
