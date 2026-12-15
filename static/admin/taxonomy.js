(() => {
  'use strict';

  const { CMS, createClass, h } = window;
  if (!CMS) return;
  const key = text => text.trim().toLowerCase();
  const separator = /[,，\n]/;

  function values(value) {
    const list = typeof value === 'string' ? value.split(separator) : Array.from(value || []);
    return list.map(item => String(item).trim()).filter(Boolean);
  }

  function options(entries, name) {
    const counts = new Map();
    for (const { data } of entries) {
      const seen = new Set();
      for (const label of values(data[name])) {
        const id = key(label);
        if (seen.has(id)) continue;
        seen.add(id);
        const item = counts.get(id) || { label, count: 0 };
        item.count++;
        counts.set(id, item);
      }
    }
    return [...counts.values()].sort((a, b) =>
      b.count - a.count || a.label.localeCompare(b.label, 'zh-CN'));
  }

  // An empty search on the required title returns complete posts, including
  // their original (non-slugified) tag and category arrays. Share both lists.
  let pending;
  let expires = 0;
  let stale = false;
  function loadOptions({ query, clearSearch }) {
    if (!pending || Date.now() > expires) {
      // Decap also caches search requests for 10s, even across a save.
      if (stale) {
        clearSearch();
        stale = false;
      }
      expires = Date.now() + 60000;
      pending = query('post-taxonomies', 'posts', ['title'], '').then(({ payload }) => {
        if (!Array.isArray(payload.hits)) throw new Error('Cannot load posts');
        return {
          tags: options(payload.hits, 'tags'),
          categories: options(payload.hits, 'categories'),
        };
      }).catch(error => {
        pending = null;
        stale = true;
        throw error;
      });
    }
    return pending;
  }
  CMS.registerEventListener({
    name: 'postSave',
    handler() { pending = null; stale = true; },
  });

  const Taxonomy = createClass({
    getInitialState() {
      return { items: [], text: '', open: false, active: -1, loading: false, failed: false };
    },
    componentWillUnmount() { this.closed = true; },
    focus() { this.input?.focus(); },
    async open() {
      if (this.props.isDisabled || this.state.open) return;
      this.setState({ open: true, active: -1, loading: true, failed: false });
      try {
        const lists = await loadOptions(this.props);
        if (!this.closed) this.setState({ items: lists[this.props.field.get('name')], loading: false });
      } catch {
        if (!this.closed) this.setState({ loading: false, failed: true });
      }
    },
    choices() {
      const selected = new Set(values(this.props.value).map(key));
      const search = key(this.state.text);
      const matches = this.state.items.filter(({ label }) =>
        !selected.has(key(label)) && key(label).includes(search));
      if (search && !selected.has(search) && !matches.some(item => key(item.label) === search)) {
        matches.push({ label: this.state.text.trim(), create: true });
      }
      return matches;
    },
    update(next) {
      // Decap supplies an Immutable List for default: [] and existing arrays.
      this.props.onChange(this.props.field.get('default').concat(next));
    },
    add(labels, remaining = '') {
      const next = values(this.props.value);
      const previousLength = next.length;
      const known = new Map(this.state.items.map(item => [key(item.label), item.label]));
      const selected = new Set(next.map(key));
      for (const label of labels) {
        const id = key(label);
        if (!id || selected.has(id)) continue;
        next.push(known.get(id) || label.trim());
        selected.add(id);
      }
      if (next.length !== previousLength) this.update(next);
      this.setState({ text: remaining, active: -1 });
    },
    change(event) {
      const text = event.target.value;
      this.open();
      if (!event.nativeEvent.isComposing && separator.test(text)) {
        const parts = text.split(separator);
        const remaining = parts.pop();
        this.add(parts, remaining);
      } else {
        this.setState({ text, active: -1 });
      }
    },
    keyDown(event) {
      if (event.nativeEvent.isComposing || event.keyCode === 229) return;
      const { active, open, text } = this.state;
      const items = this.choices();
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        this.open();
        if (!items.length) return;
        const index = event.key === 'ArrowDown' ? (active + 1) % items.length
          : active <= 0 ? items.length - 1 : active - 1;
        this.setState({ active: index }, () => {
          this.menu?.children[index]?.scrollIntoView({ block: 'nearest' });
        });
      } else if (event.key === 'Enter' && !event.ctrlKey && !event.metaKey) {
        event.preventDefault();
        if (open && items[active]) this.add([items[active].label]);
        else this.add(text.split(separator));
      } else if (event.key === 'Escape') {
        event.stopPropagation();
        this.setState({ open: false, text: '', active: -1 });
      } else if (event.key === 'Backspace' && !text && !event.repeat) {
        const next = values(this.props.value);
        if (next.length) this.update(next.slice(0, -1));
      }
    },
    render() {
      const { field, value, forID, isDisabled, classNameWrapper } = this.props;
      const { text, open, active, loading, failed } = this.state;
      const menuID = forID + '-options';
      const selected = values(value);
      const items = this.choices();
      const label = field.get('label');
      const empty = loading ? '正在读取已有' + label + '…' : failed ? '读取失败，仍可手动输入'
        : text.trim() ? '已添加该' + label : '暂无更多' + label + '，可直接输入';
      return h('div', { className: 'taxonomy' },
        h('div', { className: classNameWrapper + ' taxonomy-input', onClick: () => { this.focus(); this.open(); } },
          selected.map((item, i) => h('span', { key: item + i, className: 'taxonomy-chip' },
            item, h('button', {
              type: 'button', disabled: isDisabled, 'aria-label': '移除' + label + ' ' + item,
              onMouseDown: e => e.preventDefault(),
              onClick: e => {
                e.stopPropagation();
                this.update(selected.filter((_, index) => index !== i));
                this.focus();
              },
            }, '×'))),
          h('input', {
            id: forID, ref: el => { this.input = el; }, role: 'combobox', autoComplete: 'off',
            'aria-expanded': open, 'aria-controls': open ? menuID : undefined, 'aria-autocomplete': 'list',
            'aria-activedescendant': open && items[active] ? menuID + '-' + active : undefined,
            placeholder: selected.length ? '继续添加' : '选择或输入' + label + '，回车添加',
            value: text, disabled: isDisabled, onChange: this.change, onKeyDown: this.keyDown,
            onFocus: this.open, onBlur: () => {
              this.add(text.split(separator));
              this.setState({ open: false });
            },
          }),
          h('button', {
            type: 'button', tabIndex: -1, className: 'taxonomy-toggle', 'aria-label': (open ? '收起' : '展开') + label,
            disabled: isDisabled, onMouseDown: e => e.preventDefault(),
            onClick: e => {
              e.stopPropagation();
              this.focus();
              if (open) this.setState({ open: false, active: -1 });
              else this.open();
            },
          }, h('span', { 'aria-hidden': true }))),
        open && h('div', {
          id: menuID, role: 'listbox', 'aria-label': '可选' + label, className: 'taxonomy-menu',
          ref: el => { this.menu = el; }, onMouseDown: e => e.preventDefault(),
        }, items.length ? items.map((item, i) => h('div', {
          key: item.label, id: menuID + '-' + i, role: 'option', 'aria-selected': i === active,
          onClick: () => this.add([item.label]),
        }, item.create ? '＋ 添加“' + item.label + '”' : item.label,
        !item.create && h('small', { 'aria-hidden': true }, item.count + ' 篇')))
          : h('div', { role: 'status' }, empty)));
    },
  });

  CMS.registerWidget('taxonomy', Taxonomy, CMS.getWidget('list').preview);
})();
