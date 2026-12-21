import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const DIRECTOR_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string', description: 'Short descriptive shot or setup title' },
    vision: {
      type: 'string',
      description: 'Concise 1-2 sentence directorial vision tailored to the 3D scene',
    },
    cameraNotes: {
      type: 'array',
      items: { type: 'string' },
      description: '2-4 actionable camera framing, focal length, and movement suggestions',
    },
    lightingNotes: {
      type: 'array',
      items: { type: 'string' },
      description: '2-4 actionable lighting setup, key/fill contrast, and color temperature notes',
    },
    timingNotes: {
      type: 'array',
      items: { type: 'string' },
      description: '2-4 actionable animation timing, spacing, easing, and frame range suggestions',
    },
    shotSheet: {
      type: 'object',
      properties: {
        framing: { type: 'string' },
        lensMm: { type: 'string' },
        cameraMove: { type: 'string' },
        mood: { type: 'string' },
        frameRange: { type: 'string' },
        teamCue: { type: 'string' },
      },
      required: ['framing', 'lensMm', 'cameraMove', 'mood', 'frameRange', 'teamCue'],
    },
    sceneDirective: {
      type: 'object',
      description:
        'Optional concrete scene adjustments that can be applied directly inside the 3D studio.',
      properties: {
        applyCamera: {
          type: 'object',
          properties: {
            position: {
              type: 'array',
              items: { type: 'number' },
              description: '3-element [x, y, z] camera position',
            },
            target: {
              type: 'array',
              items: { type: 'number' },
              description: '3-element [x, y, z] look-at target',
            },
            fov: { type: 'number' },
          },
        },
        lightingPreset: {
          type: 'object',
          properties: {
            backdropHex: { type: 'string', description: 'Hex color for studio sky/backdrop e.g. #0b0e14' },
            keyColorHex: { type: 'string', description: 'Hex color for directional key light' },
            keyIntensity: { type: 'number' },
            hemiSkyHex: { type: 'string' },
            hemiGroundHex: { type: 'string' },
            hemiIntensity: { type: 'number' },
            ambientIntensity: { type: 'number' },
          },
        },
        objectAnimations: {
          type: 'array',
          description: 'Keyframe tracks to apply to named or selected scene objects',
          items: {
            type: 'object',
            properties: {
              targetRole: {
                type: 'string',
                description: 'Either "selected", "hero", or a matching object name',
              },
              easing: {
                type: 'string',
                description: 'One of linear, easeIn, easeOut, easeInOut',
              },
              keyframes: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    frame: { type: 'integer' },
                    position: { type: 'array', items: { type: 'number' } },
                    rotationDeg: { type: 'array', items: { type: 'number' } },
                    scale: { type: 'array', items: { type: 'number' } },
                  },
                  required: ['frame', 'position', 'rotationDeg', 'scale'],
                },
              },
            },
            required: ['targetRole', 'easing', 'keyframes'],
          },
        },
      },
    },
  },
  required: ['title', 'vision', 'cameraNotes', 'lightingNotes', 'timingNotes', 'shotSheet'],
};

interface DirectorRequestBody {
  prompt?: string;
  mode?: 'direction' | 'shot-notes';
  sceneContext?: {
    projectName?: string;
    fps?: number;
    totalFrames?: number;
    currentFrame?: number;
    selectedObjectName?: string | null;
    objects?: Array<{
      name: string;
      type: string;
      position: [number, number, number];
      rotationDeg: [number, number, number];
      scale: [number, number, number];
      keyframeCount: number;
    }>;
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  app.post('/api/director', async (req, res) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({
          error:
            'GEMINI_API_KEY is not configured. Add your key in the Settings > Secrets panel to use the AI Director.',
        });
      }

      const body = (req.body || {}) as DirectorRequestBody;
      const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
      if (!prompt) {
        return res.status(400).json({ error: 'Please enter a scene idea or shot prompt.' });
      }
      if (prompt.length > 2000) {
        return res.status(400).json({ error: 'Prompt is too long (max 2000 characters).' });
      }

      const mode = body.mode === 'shot-notes' ? 'shot-notes' : 'direction';
      const contextStr = body.sceneContext ? JSON.stringify(body.sceneContext) : '{}';

      const systemInstruction = [
        'You are the AI Animation Director inside Animistia Studios, a 3D animation workstation inspired by Pixar Presto and Blender.',
        'The studio uses a right-handed Y-up coordinate system (1 unit = 1 meter, floor at Y = 0, timeline frames 0 to 240).',
        'Default studio objects sit near Y = 0.5 to 1.5 depending on height (a standard 1m cube sits on the floor at Y = 0.5).',
        mode === 'shot-notes'
          ? 'Focus on generating crisp, production-ready shot notes and department handoff cues (Camera, Lighting, Animation Timing) for a team.'
          : 'Provide actionable camera, lighting, and keyframe timing direction, AND populate sceneDirective with concrete coordinates, lighting values, and keyframes (frames between 0 and 240) so the user can apply your idea to the 3D viewport with one click.',
        'Keep notes concise, specific (use exact frame numbers, degrees, positions, intensities, and hex colors), and strictly grounded in 3D cinematography.',
        'For objectAnimations, ensure arrays have exactly 3 numbers [x, y, z], frames are integers between 0 and 240, and easing is one of: linear, easeIn, easeOut, easeInOut.',
      ].join(' ');

      const userInput = `User Request: ${prompt}\n\nCurrent Scene State: ${contextStr}`;

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: userInput,
        system_instruction: systemInstruction,
        store: false,
        generation_config: {
          thinking_level: 'low',
        },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: DIRECTOR_SCHEMA,
        },
      });

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        return res.status(502).json({ error: 'The AI Director returned an empty response.' });
      }

      const parsed = JSON.parse(rawText);
      return res.json(parsed);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unexpected server error';
      console.error('AI Director error:', err);
      const status =
        message.includes('API_KEY_INVALID') || message.includes('PERMISSION_DENIED') ? 403 : 500;
      return res.status(status).json({ error: message });
    }
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Animistia Studios server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
