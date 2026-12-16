import React, { useEffect } from 'react';
import { Box, Clapperboard, Film, Layers, Mic, Plus, Scissors, Sparkles, Trash2, Wand2, X } from 'lucide-react';
import { Badge } from 'open-design-ui/badge';
import { Button } from 'open-design-ui/button';
import { Divider } from 'open-design-ui/divider';
import { IconButton } from 'open-design-ui/icon-button';
import { useNavigate } from 'react-router';
import { buildWorkspacePath } from '@/router/paths';
import { useAppStore } from '@/store/useAppStore';
import { trackUiClick } from '@/tracking/tracert';

export const AllToolsDrawer: React.FC = () => {
  const navigate = useNavigate();
  const locale = useAppStore((s) => s.locale);
  const activeProjectId = useAppStore((s) => s.activeProjectId);
  const viewMode = useAppStore((s) => s.viewMode);
  const templates = useAppStore((s) => s.templates);
  const refreshTemplates = useAppStore((s) => s.refreshTemplates);
  const createCanvasFromTemplate = useAppStore((s) => s.createCanvasFromTemplate);
  const deleteTemplate = useAppStore((s) => s.deleteTemplate);
  const addNode = useAppStore((s) => s.addNode);
  const connectNodes = useAppStore((s) => s.connectNodes);
  const getActiveCanvas = useAppStore((s) => s.getActiveCanvas);
  const setActiveDrawer = useAppStore((s) => s.setActiveDrawer);
  const openModal = useAppStore((s) => s.openModal);
  const pushToast = useAppStore((s) => s.pushToast);

  const isZh = locale === 'zh-CN';

  useEffect(() => {
    void refreshTemplates();
  }, [refreshTemplates]);

  const spawnUpscale = () => {
    const pid = useAppStore.getState().activeProjectId;
    trackUiClick('canvas_create', 'add_preset_chain', { option_value: 'upscale', trigger: 'all_tools', ...(pid ? { work_id: pid } : {}) });
    addNode('image', {
      data: {
        label: isZh ? '高清放大 (Image Upscaler)' : 'HD Upscale',
        model: 'atlascloud/image-upscaler',
        providerId: 'atlascloud',
        mode: 'upscale',
        outscale: 2,
        prompt: 'upscale, ultra sharp details, restore crisp facial features and lighting',
      },
    });
    pushToast(isZh ? '已创建高清放大节点' : 'Created HD Upscale node', 'success');
  };

  const spawnFirstLastVideo = () => {
    const pid = useAppStore.getState().activeProjectId;
    trackUiClick('canvas_create', 'add_preset_chain', { option_value: 'first_last_video', trigger: 'all_tools', ...(pid ? { work_id: pid } : {}) });
    const first = addNode('image', {
      position: { x: 140, y: 120 },
      data: { label: isZh ? '首帧关键画' : 'First Frame', aspectRatio: '9:16' },
    });
    const last = addNode('image', {
      position: { x: 140, y: 390 },
      data: { label: isZh ? '尾帧关键画' : 'Last Frame', aspectRatio: '9:16' },
    });
    const vid = addNode('video', {
      position: { x: 500, y: 240 },
      data: {
        label: isZh ? '首尾帧过渡视频' : 'First-Last Frame Video',
        mode: 'first-last-frame',
        model: 'black-forest-labs/flux-3/first-last-frame-to-video',
        durationSec: 5,
        aspectRatio: '9:16',
      },
    });
    if (first && vid) connectNodes(first.id, vid.id);
    if (last && vid) connectNodes(last.id, vid.id);
    pushToast(isZh ? '已搭建首尾帧生视频工作流' : 'Created first/last-frame video workflow', 'success');
  };

  const spawnLipSync = () => {
    const pid = useAppStore.getState().activeProjectId;
    trackUiClick('canvas_create', 'add_preset_chain', { option_value: 'lipsync', trigger: 'all_tools', ...(pid ? { work_id: pid } : {}) });
    const vidSrc = addNode('video', {
      position: { x: 140, y: 120 },
      data: {
        label: isZh ? '人物说话原视频' : 'Source Video',
        model: 'minimax/h3-developer/image-to-video',
        aspectRatio: '9:16',
      },
    });
    const audioSrc = addNode('audio', {
      position: { x: 140, y: 380 },
      data: {
        label: isZh ? '角色对白配音' : 'Dialogue TTS',
        mode: 'text-to-speech',
        audioTrackKind: 'voiceover',
        prompt: isZh ? '三年前的雨夜，真相就在这张记忆芯片里。' : 'The truth was hidden inside this chip.',
      },
    });
    const syncNode = addNode('video', {
      position: { x: 510, y: 240 },
      data: {
        label: isZh ? 'VEED 唇形同步' : 'VEED Lip-Sync',
        model: 'veed/lipsync',
        mode: 'lipsync',
        aspectRatio: '9:16',
      },
    });
    if (vidSrc && syncNode) connectNodes(vidSrc.id, syncNode.id);
    if (audioSrc && syncNode) connectNodes(audioSrc.id, syncNode.id);
    pushToast(isZh ? '已搭建唇形同步（对口型）工作流' : 'Created Lip-Sync workflow', 'success');
  };

  const spawnVideoExtend = () => {
    const pid = useAppStore.getState().activeProjectId;
    trackUiClick('canvas_create', 'add_preset_chain', { option_value: 'video_extend', trigger: 'all_tools', ...(pid ? { work_id: pid } : {}) });
    addNode('video', {
      data: {
        label: isZh ? '视频续写' : 'Video Extend',
        mode: 'video-extend',
        durationSec: 5,
        prompt: isZh ? '镜头继续平滑前推，延续人物动作与雨夜氛围' : 'Continue camera and character motion seamlessly',
      },
    });
    pushToast(isZh ? '已创建视频续写节点' : 'Created Video Extend node', 'success');
  };

  const spawnBatchStoryboard = () => {
    const txt = addNode('text', {
      position: { x: 120, y: 180 },
      data: {
        label: isZh ? '故事灵感' : 'Story Premise',
        prompt: isZh
          ? '都市雨夜悬疑短剧：黑色风衣侦探在霓虹巷口发现失踪三年的神秘全息怀表，眼神瞬间震惊。'
          : 'Neon rain detective discovers a missing holographic pocket watch in a dark alley.',
      },
    });
    const dir = addNode('director', {
      position: { x: 470, y: 180 },
      data: {
        label: isZh ? 'AI 分镜导演台' : 'AI Storyboard Director',
        model: 'deepseek-ai/deepseek-v4.1-flash',
        autoCreateWorkflow: true,
      },
    });
    if (txt && dir) connectNodes(txt.id, dir.id);
    pushToast(isZh ? '已创建分镜批量生成工作流，点击导演台即可拆解' : 'Created batch storyboard workflow', 'success');
  };

  const spawnDramaPipeline = (kind: 'short' | 'comic') => {
    const isComic = kind === 'comic';
    const text = addNode('text', {
      position: { x: 80, y: 180 },
      data: {
        label: isComic ? (isZh ? '漫剧世界观与角色' : 'Comic Bible') : isZh ? '短剧剧本大纲' : 'Short Drama Premise',
        prompt: isComic
          ? '国风赛博长安漫剧：朱雀大街上空全息灯笼矩阵闪烁，玄墨唐装剑客沈清立于飞檐之上，机械左臂泛起青铜光纹。'
          : '9:16 竖屏悬疑短剧《霓虹雨夜》：侦探林夜在雨夜霓虹街头截获神秘档案，黑客少女苏晚从全息屏幕现身警告。',
        aspectRatio: '9:16',
      },
    });
    const img1 = addNode('image', {
      position: { x: 420, y: 80 },
      data: {
        label: isComic ? (isZh ? '漫剧分镜 1 · 飞檐现身' : 'Comic Panel 1') : isZh ? '分镜 1 · 雨夜回眸' : 'Shot 1 Keyframe',
        model: isComic ? 'openai/gpt-image-2.5-flare/text-to-image' : 'google/nano-banana-3/text-to-image',
        aspectRatio: '9:16',
        prompt: isComic
          ? '赛博长安夜色，玄墨唐装剑客立于飞檐，左臂墨金机械义体青铜发光，国风赛博漫剧画风，9:16'
          : '雨夜霓虹街头，黑风衣侦探撑伞回头，湿润路面反射青蓝琥珀霓虹，35mm电影质感，9:16',
      },
    });
    const vid1 = addNode('video', {
      position: { x: 760, y: 80 },
      data: {
        label: isZh ? '动态片段 1 (H3 $0.015/s)' : 'Motion Clip 1',
        model: 'minimax/h3-developer/image-to-video',
        mode: 'image-to-video',
        durationSec: 5,
        aspectRatio: '9:16',
        prompt: '缓慢推近镜头，雨丝与衣袂随风微动，眼神锐利凝视镜头',
      },
    });
    const audio1 = addNode('audio', {
      position: { x: 760, y: 360 },
      data: {
        label: isZh ? '旁白配音 1' : 'Narration TTS 1',
        mode: 'text-to-speech',
        audioTrackKind: 'voiceover',
        prompt: isComic
          ? '朱雀大街的霓虹从未熄灭，而这一次，机械剑客回来了。'
          : '三年前那场雨夜，消失的不是一个人，而是整座城市的记忆。',
      },
    });
    const editor = addNode('editor', {
      position: { x: 1110, y: 200 },
      data: {
        label: isComic ? (isZh ? '漫剧成片合成' : 'Comic Final Stitch') : isZh ? '短剧成片合成' : 'Drama Final Stitch',
        aspectRatio: '9:16',
      },
    });

    if (text && img1) connectNodes(text.id, img1.id);
    if (img1 && vid1) connectNodes(img1.id, vid1.id);
    if (text && audio1) connectNodes(text.id, audio1.id);
    if (vid1 && editor) connectNodes(vid1.id, editor.id);
    if (audio1 && editor) connectNodes(audio1.id, editor.id);

    pushToast(
      isComic
        ? isZh
          ? '已生成国风赛博漫剧一键成片工作流'
          : 'Scaffolded Motion Comic pipeline'
        : isZh
          ? '已生成 9:16 短剧一键成片工作流'
          : 'Scaffolded Short Drama pipeline',
      'success',
    );
  };

  const wireStitcher = () => {
    const canvas = getActiveCanvas();
    const existingVideos = (canvas?.nodes ?? []).filter((n) => n.type === 'video');
    const existingAudios = (canvas?.nodes ?? []).filter((n) => n.type === 'audio');
    const editor = addNode('editor', {
      data: { label: isZh ? 'FFmpeg 视频拼接导出' : 'FFmpeg Stitcher', aspectRatio: '9:16' },
    });
    if (editor) {
      for (const v of existingVideos) connectNodes(v.id, editor.id);
      for (const a of existingAudios) connectNodes(a.id, editor.id);
    }
    pushToast(
      isZh
        ? `已创建剪辑器并自动关联 ${existingVideos.length} 个视频 + ${existingAudios.length} 个音频`
        : `Wired ${existingVideos.length} video + ${existingAudios.length} audio nodes`,
      'success',
    );
  };

  const tools = [
    {
      id: 'stage3d-node',
      title: isZh ? '放置 3D 虚拟片场节点（一景多机位）' : 'Add 3D Director Stage Node',
      desc: isZh ? '画布内直接拖 3D 白模 + 人物站位 + 多机位同步分镜 / A→B 运镜' : 'Interactive 3D blocking + multi-cam sync directly on canvas',
      icon: <Box size={16} />,
      onClick: () => {
        addNode('stage3d');
        pushToast(isZh ? '已添加 3D 虚拟片场节点到画布' : 'Added 3D Director Stage node to canvas', 'success');
      },
    },
    {
      id: 'sculta-3d',
      title: isZh ? 'Sculta 3D 代码建模弹窗' : 'Sculta 3D Code Studio',
      desc: isZh ? '编写/微调纯 Rust Sculta-Pipe 代码并导出 GLB + 4 视角图' : 'Edit Sculta-Pipe 3D scripts & capture angles',
      icon: <Box size={16} />,
      onClick: () => openModal('sculta-3d'),
    },
    {
      id: 'upscale',
      title: isZh ? '高清放大' : 'HD Upscale',
      desc: isZh ? '图片/视频画质超分重构 ($0.01)' : 'Image & video upscaling ($0.01)',
      icon: <Wand2 size={16} />,
      onClick: spawnUpscale,
    },
    {
      id: 'flf',
      title: isZh ? '首尾帧生视频' : 'First & Last Frame Video',
      desc: isZh ? '连接首尾帧图片生成丝滑转场 (FLUX 3)' : 'Interpolate start & end keyframes',
      icon: <Film size={16} />,
      onClick: spawnFirstLastVideo,
    },
    {
      id: 'lipsync',
      title: isZh ? '口型同步 (Lip-Sync)' : 'Lip-Sync Dialogue',
      desc: isZh ? '人物视频 + 配音音轨精准对口型 ($0.013)' : 'Sync mouth motion to speech ($0.013)',
      icon: <Mic size={16} />,
      onClick: spawnLipSync,
    },
    {
      id: 'extend',
      title: isZh ? '视频续写' : 'Video Extend',
      desc: isZh ? '延续原片的镜头动作与景别' : 'Continue the motion and framing of the source clip',
      icon: <Plus size={16} />,
      onClick: spawnVideoExtend,
    },
    {
      id: 'batch-sb',
      title: isZh ? '分镜批量生成' : 'Batch Storyboard',
      desc: isZh ? '故事输入 -> AI 导演台自动生成多镜工作流' : 'Premise -> AI Director auto-DAG',
      icon: <Layers size={16} />,
      onClick: spawnBatchStoryboard,
    },
    {
      id: 'short-drama',
      title: isZh ? '短剧一键成片' : 'One-Click Short Drama',
      desc: isZh ? '剧本 -> 9:16 关键帧 -> H3 $0.015/s -> 配音合成' : '9:16 drama pipeline with 1/10-cost models',
      icon: <Clapperboard size={16} />,
      onClick: () => spawnDramaPipeline('short'),
    },
    {
      id: 'comic-drama',
      title: isZh ? '漫剧一键成片' : 'One-Click Motion Comic',
      desc: isZh ? '国风赛博漫剧画风 -> 动效视频 -> TTS 成片' : 'Motion comic panels -> I2V -> TTS -> MP4',
      icon: <Sparkles size={16} />,
      onClick: () => spawnDramaPipeline('comic'),
    },
    {
      id: 'stitch',
      title: isZh ? '视频剪辑拼接' : 'FFmpeg Video Stitch',
      desc: isZh ? '自动汇聚画布所有视频/音频并导出 MP4' : 'Wire all canvas clips & audio into FFmpeg',
      icon: <Scissors size={16} />,
      onClick: wireStitcher,
    },
  ];

  return (
    <aside className="otv-drawer" aria-label={isZh ? '全部功能' : 'All Tools'}>
      <div className="otv-drawer-header">
        <h3 className="otv-drawer-title">{isZh ? '全部功能' : 'All Tools'}</h3>
        <IconButton
          type="button"
          variant="ghost"
          size="xs"
          aria-label={isZh ? '关闭抽屉' : 'Close drawer'}
          icon={<X size={15} aria-hidden="true" />}
          onClick={() => setActiveDrawer(null)}
        />
      </div>

      <div className="otv-drawer-body">
        <div className="otv-subtle" style={{ fontSize: 11.5 }}>
          {isZh ? '一键在画布搭建影视工作流模板或媒体处理链路。' : 'One-click workflow templates & media ops.'}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {tools.map((tool) => (
            <Button key={tool.id} type="button" variant="plain" className="otv-menu-node-item" onClick={tool.onClick}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                <span className="otv-menu-node-icon">{tool.icon}</span>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                  <span style={{ fontSize: 13, fontWeight: 600 }}>{tool.title}</span>
                  <span className="otv-muted" style={{ fontSize: 11.5 }}>
                    {tool.desc}
                  </span>
                </div>
              </div>
            </Button>
          ))}
        </div>

        {templates.length > 0 && (
          <>
            <Divider hairline="subtle" />
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: 12, fontWeight: 600 }}>
                {isZh ? '工作流模板库' : 'Workflow Templates'}
              </span>
              <Badge count={templates.length} variant="neutral" size="sm" />
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {templates.map((tpl) => (
                <div key={tpl.id} className="otv-preset-card" style={{ cursor: 'default' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                    <span style={{ fontSize: 12.5, fontWeight: 600 }}>{tpl.name}</span>
                    {!tpl.builtin && (
                      <IconButton
                        type="button"
                        variant="ghost"
                        size="xs"
                        aria-label={isZh ? '删除自定义模板' : 'Delete template'}
                        title={isZh ? '删除自定义模板' : 'Delete template'}
                        icon={<Trash2 size={12} aria-hidden="true" />}
                        onClick={() => void deleteTemplate(tpl.id)}
                      />
                    )}
                  </div>
                  <div className="otv-muted" style={{ fontSize: 11.5, lineHeight: 1.4 }}>
                    {tpl.description}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                    <span className="otv-badge">
                      {tpl.aspectRatio} · {tpl.nodes.length} {isZh ? '节点' : 'nodes'}
                    </span>
                    <Button
                      type="button"
                      variant="primary"
                      size="xs"
                      onClick={async () => {
                        const created = await createCanvasFromTemplate(tpl.id, tpl.name);
                        if (created && activeProjectId) {
                          if (tpl.id === 'tpl-comic-changan-16x9' && viewMode === 'canvas') setActiveDrawer(null);
                          void navigate(buildWorkspacePath(activeProjectId, viewMode, created.id), {
                            state: { remixedTemplateId: tpl.id },
                          });
                        }
                      }}
                    >
                      {isZh ? '新建模板画布' : 'Use Template'}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </aside>
  );
};
