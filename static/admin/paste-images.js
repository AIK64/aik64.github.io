(() => {
  'use strict';

  const { CMS, createClass, h } = window;
  const markdown = CMS?.getWidget('markdown');
  if (!markdown) return;

  const extensions = new Map([
    ['image/png', 'png'], ['image/jpeg', 'jpg'], ['image/webp', 'webp'], ['image/gif', 'gif'],
  ]);

  // Decap identifies draft assets by content. Reusing the name keeps earlier
  // references valid when the same screenshot is pasted more than once.
  async function imageName(file) {
    const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
    const hash = Array.from(new Uint8Array(digest).slice(0, 16), n => n.toString(16).padStart(2, '0')).join('');
    return `paste-${hash}.${extensions.get(file.type)}`;
  }

  async function stageImage(props, file, name) {
    const path = `${props.config.media_folder}/${name}`;
    const existing = props.getEntry().get('mediaFiles')?.find(item => item.get('path') === path);
    if (!existing) {
      const image = new File([file], name, { type: file.type });
      const result = await props.onPersistMedia(image, { field: props.field });
      if (result?.payload?.path !== path) throw new Error('图片添加失败，请重试或使用媒体库。');
    }
    return `${props.config.public_folder}/${name}`;
  }

  // Send the insertion through Slate so it updates Markdown, preview and undo
  // history together. Only the public path goes into the document.
  function insertImages(editor, target, urls) {
    const data = new DataTransfer();
    const text = urls.map(url => `![截图](${url})`).join('\n\n');
    const prefix = editor.innerText.replace(/\uFEFF/g, '').trim() ? '\n\n' : '';
    data.setData('text/plain', `${prefix}${text}\n\n`);
    if (editor.closest('.cms-editor-visual')) {
      // Match Decap's Image component so unsaved files resolve via getAsset.
      const images = urls.map(image => ({
        type: 'shortcode', id: 'image',
        data: { shortcode: 'image', shortcodeData: { image, alt: '截图', title: '' } },
        children: [{ text: '' }],
      }));
      const paragraph = { type: 'paragraph', children: [{ text: '' }] };
      const fragment = JSON.stringify([paragraph, ...images, paragraph]);
      data.setData('application/x-slate-fragment', btoa(encodeURIComponent(fragment)));
    }
    const input = new InputEvent('beforeinput', {
      inputType: 'insertFromPaste', dataTransfer: data, bubbles: true, cancelable: true,
      targetRanges: [new StaticRange(target)],
    });
    if (editor.dispatchEvent(input)) {
      const unhandled = editor.dispatchEvent(new ClipboardEvent('paste', {
        clipboardData: data, bubbles: true, cancelable: true,
      }));
      if (unhandled) throw new Error('无法插入图片，请使用媒体库。');
    }
  }

  const PasteMarkdown = createClass({
    getInitialState() { return { message: '' }; },
    componentWillUnmount() { this.closed = true; },
    focus() { this.control?.focus(); },
    isValid() {
      return this.busy ? { error: { message: '请等图片添加完成后再保存。' } } : true;
    },
    dragOver(event) {
      if (Array.from(event.dataTransfer.items).some(item => item.type.startsWith('image/'))) {
        event.preventDefault();
        event.dataTransfer.dropEffect = 'copy';
      }
    },
    async receive(event) {
      const editor = event.target.closest('[data-slate-editor="true"][contenteditable="true"]');
      if (!editor || this.props.isDisabled || this.props.field.get('name') !== 'body') return;
      const transfer = event.clipboardData || event.dataTransfer;
      const files = Array.from(transfer?.files || []).filter(file => file.type.startsWith('image/'));
      if (!files.length) return;
      event.preventDefault();
      event.stopPropagation();
      if (this.busy) {
        this.setState({ message: '正在处理上一次粘贴，请稍后重试。' });
        return;
      }
      if (files.some(file => !extensions.has(file.type) || !file.size)) {
        this.setState({ message: '请使用 PNG、JPEG、WebP 或 GIF 图片。' });
        return;
      }

      if (event.type === 'drop') {
        const point = document.caretPositionFromPoint?.(event.clientX, event.clientY);
        const range = document.caretRangeFromPoint?.(event.clientX, event.clientY);
        const node = point?.offsetNode || range?.startContainer;
        editor.focus();
        if (node && editor.contains(node)) window.getSelection().collapse(node, point?.offset ?? range.startOffset);
      }
      const selection = window.getSelection();
      if (!selection.rangeCount || !editor.contains(selection.anchorNode)) return;
      const target = selection.getRangeAt(0).cloneRange();
      this.busy = true;
      this.setState({ message: '正在添加图片…' });
      try {
        const urls = [];
        for (const file of files) {
          const name = await imageName(file);
          if (this.closed) return;
          urls.push(await stageImage(this.props, file, name));
        }
        if (this.closed) return;
        if (!editor.isConnected || !editor.contains(target.startContainer) || !editor.contains(target.endContainer)) {
          throw new Error('编辑位置已变动，请放好光标后重新粘贴。');
        }
        editor.focus();
        selection.removeAllRanges();
        selection.addRange(target);
        insertImages(editor, target, urls);
        this.setState({ message: '图片已添加，将随文章一起保存。' });
      } catch (error) {
        if (!this.closed) this.setState({ message: error.message || '添加图片失败，请重新粘贴。' });
      } finally {
        this.busy = false;
      }
    },
    render() {
      return h('div', { onPasteCapture: this.receive, onDropCapture: this.receive, onDragOverCapture: this.dragOver },
        h(markdown.control, { ...this.props, ref: control => { this.control = control; } }),
        h('div', { role: 'status', style: { padding: '8px 12px', fontSize: '13px' } },
          this.state.message || '可按 Ctrl+V 粘贴截图，或将图片拖入正文。'));
    },
  });

  CMS.registerWidget('markdown', PasteMarkdown, markdown.preview, markdown.schema);

  // Undo removes the reference, but Decap still commits pending media files.
  CMS.registerEventListener({
    name: 'preSave',
    handler({ entry }) {
      const body = entry.getIn(['data', 'body']) || '';
      const unused = entry.get('mediaFiles')?.filter(file => {
        const name = file.get('path')?.split('/').pop();
        return file.get('draft') && /^paste-[a-f0-9]{32}\./.test(name) && !body.includes(name);
      });
      if (unused?.size && !window.confirm(`有 ${unused.size} 张粘贴的图片已不在正文中，保存仍会将它们上传到公开仓库。继续保存吗？`)) {
        throw new Error('已取消保存。请在媒体库中移除不需要的待上传图片。');
      }
    },
  });
})();
