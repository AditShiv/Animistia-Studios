export type ObjectKind =
  | 'cube'
  | 'sphere'
  | 'cylinder'
  | 'plane'
  | 'cone'
  | 'pointLight'
  | 'camera'
  | 'glb';

export type EasingType = 'linear' | 'easeIn' | 'easeOut' | 'easeInOut';

export type ShadingMode = 'wireframe' | 'solid' | 'rendered';

export type TransformMode = 'translate' | 'rotate' | 'scale';

export type FpsOption = 12 | 24 | 30 | 60;

export type Vec3Tuple = [number, number, number];

export interface Keyframe {
  frame: number;
  position: Vec3Tuple;
  rotation: Vec3Tuple; // Degrees [x, y, z]
  scale: Vec3Tuple;
}

export interface MaterialProperties {
  color: string;
  roughness: number;
  metalness: number;
}

export interface LightProperties {
  color: string;
  intensity: number;
}

export interface CameraProperties {
  fov: number;
}

export type CurveChannelKey =
  | 'positionX'
  | 'positionY'
  | 'positionZ'
  | 'rotationX'
  | 'rotationY'
  | 'rotationZ'
  | 'scaleX'
  | 'scaleY'
  | 'scaleZ';

export interface BoneInfo {
  id: string;
  name: string;
  parentId: string | null;
  depth: number;
  restRotation: Vec3Tuple; // Degrees [x, y, z]
  restPosition?: Vec3Tuple; // Local rest position [x, y, z]
}

export interface BoneTransform {
  rotation: Vec3Tuple; // Degrees [x, y, z]
  position?: Vec3Tuple; // Local offset from restPosition [dx, dy, dz]
}

export interface BoneKeyframe {
  frame: number;
  rotation: Vec3Tuple; // Degrees [x, y, z]
  position?: Vec3Tuple; // Local offset from restPosition [dx, dy, dz]
}

export type AutoRigJointGroup =
  | 'core'
  | 'head'
  | 'leftArm'
  | 'rightArm'
  | 'leftLeg'
  | 'rightLeg';

export interface AutoRigJointDef {
  id: string;
  name: string;
  parentId: string | null;
  depth: number;
  position: Vec3Tuple; // Local position inside normalized GLB wrapper
  group: AutoRigJointGroup;
}

export type WeightBrushMode = 'smooth' | 'add' | 'subtract' | 'erase';

export interface WeightStats {
  vertexCount: number;
  affectedCount: number;
  strayCount: number;
  maxWeight: number;
}

export interface MeshDiagnosticStats {
  totalTriangles: number;
  invertedTriangles: number;
  nonManifoldTriangles: number;
  boundaryEdges: number;
  unnormalizedVertices: number;
}

export interface AutoRigState {
  status: 'guide' | 'bound';
  bindingMode?: 'skinned' | 'proxy';
  joints: AutoRigJointDef[];
  symmetry: boolean;
  skinFalloff: number; // Joint stiffness (1.5 soft - 5.0 rigid)
  smoothWristAnkle?: boolean; // Wider smoothstep roll across wrist/ankle cuffs
  externalWebhookUrl?: string;
}

export type RenderExportFormat = 'png-zip' | 'png-seq' | 'video';
export type RenderResolutionPreset = '720p' | '1080p';

export interface RenderExportConfig {
  format: RenderExportFormat;
  resolution: RenderResolutionPreset;
  fps: FpsOption;
  startFrame: number;
  endFrame: number;
  cameraId: string; // 'active' or scene camera object id
}

export interface SceneObjectData {
  id: string;
  name: string;
  kind: ObjectKind;
  visible: boolean;
  position: Vec3Tuple;
  rotation: Vec3Tuple; // Degrees
  scale: Vec3Tuple;
  material: MaterialProperties;
  light?: LightProperties;
  camera?: CameraProperties;
  easing: EasingType;
  channelEasing?: Partial<Record<CurveChannelKey, EasingType>>;
  keyframes: Keyframe[];
  glbAssetId?: string;
  glbFileName?: string;
  bones?: BoneInfo[];
  bonePoses?: Record<string, BoneTransform>;
  boneKeyframes?: Record<string, BoneKeyframe[]>;
  showRigOverlay?: boolean;
  autoRig?: AutoRigState;
  rigRevision?: number;
  weightVersion?: string;
}

export interface StudioLighting {
  backdropColor: string;
  ambientIntensity: number;
  hemiSkyColor: string;
  hemiGroundColor: string;
  hemiIntensity: number;
  keyColor: string;
  keyIntensity: number;
}

export interface StudioProject {
  name: string;
  fps: FpsOption;
  totalFrames: number;
  lighting: StudioLighting;
  objects: SceneObjectData[];
}

export interface DirectorShotSheet {
  framing: string;
  lensMm: string;
  cameraMove: string;
  mood: string;
  frameRange: string;
  teamCue: string;
}

export interface DirectorSceneDirective {
  applyCamera?: {
    position?: Vec3Tuple;
    target?: Vec3Tuple;
    fov?: number;
  };
  lightingPreset?: {
    backdropHex?: string;
    keyColorHex?: string;
    keyIntensity?: number;
    hemiSkyHex?: string;
    hemiGroundHex?: string;
    hemiIntensity?: number;
    ambientIntensity?: number;
  };
  objectAnimations?: Array<{
    targetRole: string;
    easing: EasingType;
    keyframes: Array<{
      frame: number;
      position: Vec3Tuple;
      rotationDeg: Vec3Tuple;
      scale: Vec3Tuple;
    }>;
  }>;
}

export interface DirectorResponse {
  title: string;
  vision: string;
  cameraNotes: string[];
  lightingNotes: string[];
  timingNotes: string[];
  shotSheet: DirectorShotSheet;
  sceneDirective?: DirectorSceneDirective;
}
