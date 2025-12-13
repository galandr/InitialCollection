const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = 3000;

// Function to get current time in minutes since midnight (local time zone)
function getCurrentTimeInMinutes() {
  const now = new Date();
  const hours = now.getHours();
  const minutes = now.getMinutes();
  const seconds = now.getSeconds();
  const milliseconds = now.getMilliseconds();
  // Return precise time in minutes since midnight
  return hours * 60 + minutes + seconds / 60 + milliseconds / 60000;
}

// Function to generate a random number from standard normal distribution N(0,1)
// Using Box-Muller transform
function generateStandardNormal() {
  // Box-Muller transform: generates two independent standard normal random variables
  const u1 = Math.random();
  const u2 = Math.random();
  const z0 = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  return z0;
}

// Function to generate sine wave data with noise: sin(2*π*t/(24*60)) + X(t)
// where X(t) ~ N(0,1) is a standard normal random variable
// Generates data from t=0 up to t=timeRange
// Each call generates fresh random noise (updates every second when polled)
function generateSineWaveData(numPoints = 100, timeRange = 1440) {
  const data = [];
  
  // If timeRange is 0 or very small, return single point at t=0
  if (timeRange <= 0) {
    const noise = generateStandardNormal();
    return [{ t: 0, value: Math.sin(0) + noise }];
  }
  
  // Generate evenly spaced points from 0 to timeRange (inclusive)
  const step = timeRange / numPoints;
  
  for (let i = 0; i <= numPoints; i++) {
    const t = Math.min(i * step, timeRange); // Ensure we don't exceed timeRange due to floating point precision
    const sineValue = Math.sin(2 * Math.PI * t / (24 * 60));
    const noise = generateStandardNormal(); // X(t) ~ N(0,1)
    const value = sineValue + noise; // sin(2πt/(24*60)) + X(t)
    data.push({ t: t, value: value });
  }
  
  return data;
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  
  // REST API endpoint for sine wave data
  if (url.pathname === '/api/sine-wave') {
    const numPoints = parseInt(url.searchParams.get('points')) || 100;
    // Use current time in minutes (local time zone) if range not specified, otherwise use provided range
    const timeRange = url.searchParams.has('range') 
      ? parseFloat(url.searchParams.get('range')) 
      : getCurrentTimeInMinutes();
    
    const data = generateSineWaveData(numPoints, timeRange);
    
    res.writeHead(200, { 
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*'
    });
    res.end(JSON.stringify(data));
    return;
  }
  
  // Serve the HTML file
  if (req.url === '/' || req.url === '/index.html') {
    const filePath = path.join(__dirname, 'index.html');
    fs.readFile(filePath, (err, data) => {
      if (err) {
        res.writeHead(500, { 'Content-Type': 'text/plain' });
        res.end('Error loading page');
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end(data);
    });
  } else {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('404 Not Found');
  }
});

server.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}/`);
});

