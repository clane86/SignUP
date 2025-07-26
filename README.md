# SignUP App

SignUP is a Dockerized Node + React application designed to manage and display signs in a browser-based interface. It allows creating, editing, displaying, renaming, and deleting sign content in real-time.

## 🚀 Features
- Dashboard to view all signs
- Fullscreen viewer for each sign
- Rich-text editor using `react-quill`
- Real-time updates with Socket.IO
- Clean Docker multistage build

## 🛠 Tech Stack
- Node.js + Express (backend)
- React (frontend, React 18)
- React Quill (v1.3.5)
- Docker

## 🧪 Local Development
To build and run the app with Docker:

```bash
docker build -t signup-app:latest .
docker run -d --name signup-app -p 3000:3000 signup-app:latest
```

Then visit: `http://localhost:3000`

## 📁 Project Structure
```
/frontend         # React frontend
/backend          # Express backend
/frontend/build   # Built static assets (auto-generated)
/Dockerfile       # Multistage build file
```

## 🔖 Tags
This version represents the **alpha build** of the application, confirmed to work with:
- React 18.2.0
- react-quill 1.3.5
- Patched AJV dependencies for compatibility

## ⚠️ Notes
- `web-vitals` removed to fix build
- `ajv` pinned to 8.12.0 to prevent terser-webpack-plugin failure
- Requires Docker 20+ and Node 20+

## 📄 License
MIT or custom — your choice.
