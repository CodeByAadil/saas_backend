# saas_backend
Backend API for TeamFlow SaaS platform built with Node.js and Express, supporting authentication, multi-tenancy, task management, and subscription billing.


```
/backend
├─ src/
│ ├─ config/
│ │ ├─ db.ts ← Mongoose connect
│ │ ├─ redis.ts ← session / queue
│ │ └─ env.ts ← zod env schema
│ ├─ models/
│ │ ├─ User.ts
│ │ ├─ Workspace.ts
│ │ ├─ Task.ts
│ │ └─ Subscription.ts
│ ├─ routes/
│ │ ├─ auth.routes.ts
│ │ ├─ workspace.routes.ts
│ │ ├─ task.routes.ts
│ │ ├─ member.routes.ts
│ │ ├─ ai.routes.ts
│ │ └─ billing.routes.ts
│ ├─ controllers/
│ │ ├─ auth.controller.ts
│ │ ├─ workspace.controller.ts
│ │ ├─ task.controller.ts
│ │ ├─ ai.controller.ts
│ │ └─ billing.controller.ts
│ ├─ middleware/
│ │ ├─ authenticate.ts ← JWT verify
│ │ ├─ authorize.ts ← RBAC guard
│ │ ├─ workspaceScope.ts ← tenant guard
│ │ ├─ rateLimiter.ts
│ │ └─ errorHandler.ts
│ ├─ services/
│ │ ├─ ai.service.ts ← OpenAI/Anthropic
│ │ ├─ s3.service.ts
│ │ ├─ stripe.service.ts
│ │ ├─ email.service.ts
│ │ └─ socket.service.ts
│ ├─ sockets/
│ │ ├─ index.ts ← Socket.io init
│ │ ├─ task.socket.ts
│ │ └─ workspace.socket.ts
│ ├─ utils/
│ │ ├─ jwt.ts
│ │ ├─ pagination.ts
│ │ └─ slugify.ts
│ └─ app.ts ← Express + Socket.io
├─ tests/
│ ├─ unit/
│ └─ integration/
├─ .env.example
└─ server.ts ← entrypoint
```