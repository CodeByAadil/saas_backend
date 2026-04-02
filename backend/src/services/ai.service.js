/**
 * services/ai.service.js
 *
 * Thin abstraction over OpenAI and Anthropic SDKs.
 * Provider is chosen by which API key is present in env:
 *   - ANTHROPIC_API_KEY takes priority (Claude is better at structured JSON output)
 *   - Falls back to OPENAI_API_KEY
 *
 * Two public functions:
 *   summarizeTask(task)           → string summary
 *   generateTasks(prompt, count)  → Task[] (title, description, priority)
 */

import { env } from '../config/env.js';

// ── Provider selection ────────────────────────────────────────────────────────

function getProvider() {
    if (env.ANTHROPIC_API_KEY) return 'anthropic';
    if (env.OPENAI_API_KEY) return 'openai';
    throw new Error('No AI API key configured. Set ANTHROPIC_API_KEY or OPENAI_API_KEY.');
}

// Lazy-load SDK to avoid import errors if the key isn't configured
async function getAnthropicClient() {
    const { default: Anthropic } = await import('@anthropic-ai/sdk');
    return new Anthropic({ apiKey: env.ANTHROPIC_API_KEY });
}

async function getOpenAIClient() {
    const { default: OpenAI } = await import('openai');
    return new OpenAI({ apiKey: env.OPENAI_API_KEY });
}

// ── Core completion helper ────────────────────────────────────────────────────
/**
 * Sends a prompt and returns the text response.
 * Normalises the different SDK interfaces into one function.
 *
 * @param {string} systemPrompt
 * @param {string} userPrompt
 * @param {number} [maxTokens=1024]
 * @returns {Promise<string>}
 */
async function complete(systemPrompt, userPrompt, maxTokens = 1024) {
    const provider = getProvider();

    if (provider === 'anthropic') {
        const client = await getAnthropicClient();
        const response = await client.messages.create({
            model: 'claude-opus-4-6',
            max_tokens: maxTokens,
            system: systemPrompt,
            messages: [{ role: 'user', content: userPrompt }],
        });
        return response.content[0].text.trim();
    }

    // OpenAI
    const client = await getOpenAIClient();
    const response = await client.chat.completions.create({
        model: 'gpt-4o',
        max_tokens: maxTokens,
        messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
        ],
    });
    return response.choices[0].message.content.trim();
}

// ── Public API ────────────────────────────────────────────────────────────────

/**
 * Generates a concise summary for a task.
 *
 * @param {{ title: string, description: string, status: string, priority: string }} task
 * @returns {Promise<string>} 2–3 sentence plain-text summary
 */
export async function summarizeTask(task) {
    const system = `You are a project management assistant. 
Write a concise 2–3 sentence summary of the task. 
Focus on what needs to be done, why it matters, and any key constraints. 
Plain text only — no markdown.`;

    const user = `Task title: ${task.title}
Description: ${task.description || '(no description)'}
Status: ${task.status}
Priority: ${task.priority}`;

    return complete(system, user, 256);
}

/**
 * Generates a structured list of tasks from a natural language prompt.
 *
 * @param {string}  prompt  — e.g. "Build a user authentication flow"
 * @param {number}  count   — number of tasks to generate (default 5)
 * @param {string}  workspaceContext — optional workspace name for context
 * @returns {Promise<Array<{ title: string, description: string, priority: string, tags: string[] }>>}
 */
export async function generateTasks(prompt, count = 5, workspaceContext = '') {
    const system = `You are a senior engineering project manager.
Given a feature or goal description, break it down into ${count} actionable development tasks.

Respond ONLY with a valid JSON array. No preamble, no markdown fences, no explanation.
Each task object must have exactly these fields:
  - title:       short imperative string (max 80 chars)
  - description: 1–2 sentences of implementation detail
  - priority:    one of "low" | "medium" | "high" | "urgent"
  - tags:        array of 1–3 relevant lowercase strings (e.g. ["backend", "auth"])

Example output format:
[
  {
    "title": "Set up JWT middleware",
    "description": "Implement Express middleware that validates Bearer tokens on protected routes.",
    "priority": "high",
    "tags": ["backend", "auth"]
  }
]`;

    const user = `${workspaceContext ? `Project context: ${workspaceContext}\n` : ''}Goal: ${prompt}`;

    const raw = await complete(system, user, 2048);

    // Strip any accidental markdown fences the model may have added
    const cleaned = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();

    let tasks;
    try {
        tasks = JSON.parse(cleaned);
    } catch {
        throw new Error(`AI returned invalid JSON. Raw response: ${raw.slice(0, 200)}`);
    }

    if (!Array.isArray(tasks)) {
        throw new Error('AI response was not a JSON array');
    }

    // Validate and sanitize each task
    return tasks.slice(0, count).map((t, i) => ({
        title: String(t.title || `Task ${i + 1}`).slice(0, 80),
        description: String(t.description || ''),
        priority: ['low', 'medium', 'high', 'urgent'].includes(t.priority) ? t.priority : 'medium',
        tags: Array.isArray(t.tags) ? t.tags.slice(0, 3).map(String) : [],
    }));
}

/**
 * Generates a plain-text status digest for an entire workspace.
 *
 * @param {{ name: string }} workspace
 * @param {Array<{ title: string, status: string, priority: string }>} tasks
 * @returns {Promise<string>}
 */
export async function generateWorkspaceReport(workspace, tasks) {
    const system = `You are a project management assistant writing a weekly status report.
Be concise, factual, and actionable. Plain text only. Max 200 words.`;

    const taskSummary = tasks
        .map((t) => `- [${t.status}] ${t.title} (${t.priority})`)
        .join('\n');

    const user = `Workspace: ${workspace.name}
Total tasks: ${tasks.length}

Tasks:
${taskSummary}

Write a brief status digest covering: overall progress, any blockers or high-priority items, and recommended next actions.`;

    return complete(system, user, 512);
}