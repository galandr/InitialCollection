# UI Web Server

A minimal Node.js web server with a hello-world example.

## Requirements

- Node.js (version 12.0.0 or higher)

## Installation

No additional dependencies required - uses only Node.js built-in modules.

## Running the Server

```bash
npm start
```

Or directly with Node.js:

```bash
node source/server.js
```

## Usage

Once the server is running, open your browser and navigate to:

```
http://localhost:3000
```

You should see the "Hello World!" page.

## Project Structure

```
UI/
├── source/
│   ├── server.js    # Node.js HTTP server
│   └── index.html   # Hello World webpage
├── tests/           # Test files (to be added)
├── package.json     # Node.js project configuration
└── README.md        # This file
```
