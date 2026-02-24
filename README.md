# Stakeholder Meeting Simulator

## Setup & Running

### 1. Add Your OpenAI API Key

The project already includes two `.env` files.  
Open it and add your OpenAI API key to the existing entry:

```
OPENAI_API_KEY=your_api_key_here
```

## Make sure you do this for both files. They are located in the ai_backend folder and the integrated_virtual_agent folder.

### 2. Start the Flask Backend

From the project root, navigate to the backend folder and start the API:

```bash
cd ai_backend
python ai_negotiator_api_cors.py
```

This runs the Flask stakeholder meeting API at **http://127.0.0.1:5000**

---

### 3. Start the Frontend Server

In a new terminal window:

```bash
cd integrated_virtual_agent
cd front-end
npm install   # Run this once to install all dependencies
npm start
```

This starts the Node.js server at **http://127.0.0.1:3000**

---

### 4. Access the Web Interface

Open your browser and go to:  
**http://127.0.0.1:3000**

---

## Notes

- Always run **`ai_negotiator_api_cors.py`** first before starting the Node server.
- The backend runs on **port 5000**, and the frontend on **port 3000**.
- Both must remain running simultaneously for full functionality.
- If you encounter dependency issues, rerun `npm install` inside the `integrated_virtual_agent` folder.

---
