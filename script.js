const tabs = Array.from(document.querySelectorAll('.workspace-tab'));
const panels = tabs.map((tab) => document.getElementById(tab.getAttribute('aria-controls')));
const card = document.querySelector('#workspace-object');
const tabList = document.querySelector('.workspace-tabs');
const launcherTab = document.querySelector('#workspace-launch-tab');
const standardTab = document.querySelector('#workspace-standard-tab');
const launcher = document.querySelector('#workspace-launch-panel');
const cardSearch = launcher.querySelector('[data-card-search]');
const newTab = document.querySelector('[data-new-tab]');

function isGroup(value) {
  return value !== null && typeof value === 'object';
}

function parseYaml(text) {
  const data = jsyaml.load(text, { schema: jsyaml.CORE_SCHEMA });
  const ancestors = new Set();

  function validate(value) {
    if (!isGroup(value)) return;
    if (ancestors.has(value)) throw new Error('Circular YAML references cannot be shown in Structure.');
    ancestors.add(value);
    Object.values(value).forEach(validate);
    ancestors.delete(value);
  }

  validate(data);
  return data;
}

function displayValue(value) {
  if (Array.isArray(value)) return count(value.length, 'item');
  if (isGroup(value)) return '';
  return value === '' ? '""' : String(value);
}

function count(number, label) {
  return `${number} ${label}${number === 1 ? '' : 's'}`;
}

function editValue(input, original) {
  if (typeof original === 'string') return input;
  if (!input.trim()) return null;

  const value = jsyaml.load(input, { schema: jsyaml.CORE_SCHEMA });
  if (isGroup(value)) throw new Error('Use YAML to edit a value into a list or an object.');
  return value ?? null;
}

function mountWorkspace() {
  const find = (selector) => card.querySelector(selector);
  const actions = find('[data-edit-actions]');
  const structureActions = find('[data-structure-actions]');
  const cancel = find('[data-action="cancel"]');
  const apply = find('[data-action="apply"]');
  const message = find('[data-message]');
  const structure = find('[data-structure]');
  const search = find('input[type="search"]');
  const rows = find('tbody');
  const empty = find('[data-empty]');
  const source = find('.yaml-source');
  const editor = find('.yaml-editor');
  const footer = find('.yaml-footer');
  const collapsed = new Set();

  let saved;
  let draft;
  let activeTab = standardTab;
  let roots = [];
  const standard = mountStandardFlow(
    () => saved,
    (changes) => { saved = changes; },
  );

  function showMessage(text) {
    message.textContent = text;
    message.hidden = !text;
  }

  function makeNodes(data, path, editing) {
    const group = isGroup(data);
    const entries = group ? Object.entries(data) : [[null, data]];
    const list = Array.isArray(data);

    return entries.map(([key, value]) => {
      const label = list ? `[${key}]` : key ?? 'Value';
      const nodePath = key === null ? path : [...path, key];
      const group = isGroup(value);
      const children = group ? makeNodes(value, nodePath, editing) : [];
      const row = document.createElement('tr');
      const field = document.createElement('div');
      field.className = group ? 'structure-field structure-group' : 'structure-field';
      field.style.setProperty('--depth', path.length);

      const identity = JSON.stringify(nodePath);
      let toggle;
      const marker = document.createElement(children.length ? 'button' : 'span');
      if (children.length) {
        toggle = marker;
        toggle.type = 'button';
        toggle.className = 'structure-toggle';
        toggle.addEventListener('click', () => {
          if (!collapsed.delete(identity)) collapsed.add(identity);
          filterRows();
        });
      } else {
        marker.className = 'structure-leaf';
        marker.setAttribute('aria-hidden', 'true');
        marker.textContent = group ? '◇' : '·';
      }
      field.append(marker);

      const name = document.createElement('span');
      name.textContent = label;
      field.append(name);

      row.insertCell().append(field);
      const valueCell = row.insertCell();
      valueCell.className = 'structure-value';
      const display = displayValue(value);
      let valueInput;
      let inputText;
      if (editing && !group) {
        inputText = value === null ? '' : String(value);
        valueInput = document.createElement(inputText.length > 80 || inputText.includes('\n') ? 'textarea' : 'input');
        valueInput.className = 'structure-input';
        valueInput.value = inputText;
        valueInput.setAttribute('aria-label', `Value: ${nodePath.join(' / ') || label}`);
        valueCell.append(valueInput);
      } else {
        valueCell.textContent = display;
      }
      return { key, label, value, display, identity, row, toggle, children, valueInput, inputText };
    });
  }

  function filterRows() {
    const query = search.value.trim().toLowerCase();

    function updateNode(node, visible, ancestorMatches) {
      const label = node.label;
      const value = node.valueInput?.value ?? node.display;
      const matches = ancestorMatches || label.toLowerCase().includes(query) || value.toLowerCase().includes(query);
      const expanded = Boolean(query) || !collapsed.has(node.identity);
      let childMatches = false;
      for (const child of node.children) {
        childMatches = updateNode(child, visible && expanded, Boolean(query) && matches) || childMatches;
      }
      if (node.toggle) {
        node.toggle.disabled = Boolean(query);
        node.toggle.setAttribute('aria-expanded', String(expanded));
        node.toggle.setAttribute('aria-label', `${expanded ? 'Collapse' : 'Expand'} ${label}`);
      }
      node.row.hidden = !visible || !(matches || childMatches);
      return matches || childMatches;
    }

    let hasResults = false;
    for (const node of roots) hasResults = updateNode(node, true, false) || hasResults;
    empty.hidden = hasResults;
    empty.textContent = query ? 'No matching fields or values.' : 'No fields to display.';
  }

  function showStructure(data, editing) {
    roots = data === undefined ? [] : makeNodes(data, [], editing);
    const fragment = document.createDocumentFragment();
    let fields = 0;
    let groups = 0;

    function appendNodes(nodes, list) {
      for (const node of nodes) {
        fragment.append(node.row);
        if (!list && node.key !== null) fields += 1;
        if (isGroup(node.value)) groups += 1;
        appendNodes(node.children, Array.isArray(node.value));
      }
    }

    appendNodes(roots, Array.isArray(data));
    rows.replaceChildren(fragment);
    filterRows();
    find('[data-count]').textContent = `${count(fields, 'field')} · ${count(groups, 'group')}`;
  }

  function showYaml(text) {
    const content = text.replace(/\r\n?/g, '\n').replace(/\n$/, '');
    const lines = text ? content.split('\n').length : 0;
    find('code').textContent = content;
    find('.yaml-line-numbers').textContent = Array.from({ length: lines }, (_, i) => i + 1).join('\n');
    find('[data-count]').textContent = count(lines, 'line');
  }

  function render() {
    const editing = activeTab.hasAttribute('data-edit');
    const current = editing ? draft : saved;
    const yaml = activeTab.dataset.view === 'yaml';
    showMessage('');
    structure.hidden = !current || yaml;
    source.hidden = !current || !yaml || editing;
    editor.hidden = !current || !yaml || !editing;
    footer.hidden = !current;
    actions.hidden = !editing;
    structureActions.hidden = !current || editing || yaml;
    if (!current) return;

    find('[data-source]').textContent = 'workspace.yaml';
    find('[data-mode]').textContent = editing ? 'Editing draft' : 'Read-only';
    if (yaml) {
      if (editing) editor.value = current.text;
      showYaml(current.text);
    } else {
      showStructure(current.data, editing);
    }
  }

  function readStructure() {
    let changed = false;

    function collectValue(node) {
      if (isGroup(node.value)) return collectChildren(node.value, node.children);
      if (!node.valueInput || node.valueInput.value === node.inputText) return node.value;

      changed = true;
      try {
        return editValue(node.valueInput.value, node.value);
      } catch (error) {
        node.valueInput.focus();
        throw error;
      }
    }

    function collectChildren(value, nodes) {
      if (Array.isArray(value)) return nodes.map(collectValue);
      return Object.fromEntries(nodes.map((node) => [node.key, collectValue(node)]));
    }

    const data = isGroup(draft.data)
      ? collectChildren(draft.data, roots)
      : roots.length ? collectValue(roots[0]) : undefined;
    return changed ? { data, text: jsyaml.dump(data) } : draft;
  }

  function readDraft(validateCode) {
    if (activeTab.dataset.view === 'structure') return readStructure();
    const text = editor.value;
    return validateCode ? { text, data: parseYaml(text) } : { text };
  }

  function openTabs() {
    return Array.from(tabList.querySelectorAll('.workspace-tab-item:not([hidden]) .workspace-tab'));
  }

  function updateTabBar() {
    newTab.hidden = !launcherTab.parentElement.hidden;
    const visible = openTabs();
    for (const tab of visible) {
      tab.parentElement.querySelector('.workspace-tab-close').disabled = tab === launcherTab && visible.length === 1;
    }
  }

  function activateTab(tab) {
    activeTab = tab;
    const item = tab.parentElement;
    if (item.hidden) {
      item.hidden = false;
      tabList.append(item);
    }
    tabs.forEach((item, index) => {
      const selected = item === tab;
      item.tabIndex = selected ? 0 : -1;
      item.setAttribute('aria-selected', String(selected));
      panels[index].hidden = !selected;
    });
    if (tab.dataset.view) {
      panels[tabs.indexOf(tab)].append(card);
      if (saved) render();
    }
    updateTabBar();
  }

  function changeTab(tab) {
    if (tab === activeTab) return false;
    const editing = tab.hasAttribute('data-edit');
    if (editing && !saved) return false;
    const needsStructure = editing && tab.dataset.view === 'structure';

    try {
      if (activeTab.hasAttribute('data-edit')) draft = readDraft(needsStructure);
      if (editing && !draft) draft = saved;
      if (needsStructure && !Object.hasOwn(draft, 'data')) {
        draft = { text: draft.text, data: parseYaml(draft.text) };
      }
    } catch (error) {
      showMessage(error.reason ?? error.message);
      return false;
    }

    activateTab(tab);
    return true;
  }

  function closeTab(tab) {
    const visible = openTabs();
    if (tab === launcherTab && visible.length === 1) return;

    if (activeTab === tab) {
      const index = visible.indexOf(tab);
      const destination = visible[index + 1] ?? visible[index - 1] ?? launcherTab;
      if (!changeTab(destination)) return;
      destination.focus();
    }
    tab.parentElement.hidden = true;
    updateTabBar();
  }

  tabs.forEach((tab) => {
    tab.addEventListener('click', () => changeTab(tab));
    tab.parentElement.querySelector('.workspace-tab-close').addEventListener('click', () => closeTab(tab));
    tab.addEventListener('keydown', (event) => {
      if (event.key === 'Delete') {
        event.preventDefault();
        closeTab(tab);
        return;
      }
      const visible = openTabs();
      const index = visible.indexOf(tab);
      const destinations = {
        ArrowLeft: (index + visible.length - 1) % visible.length,
        ArrowRight: (index + 1) % visible.length,
        Home: 0,
        End: visible.length - 1,
      };
      if (!Object.hasOwn(destinations, event.key)) return;

      event.preventDefault();
      const destination = visible[destinations[event.key]];
      if (changeTab(destination)) destination.focus();
    });
  });

  const sections = Array.from(launcher.querySelectorAll('[data-launcher-section]'));
  const emptyResults = launcher.querySelector('[data-launcher-empty]');

  function filterCards() {
    const query = cardSearch.value.trim().toLowerCase();
    const matches = [];
    for (const section of sections) {
      section.hidden = true;
      for (const tile of section.querySelectorAll('[data-open]')) {
        const label = tile.textContent.trim().toLowerCase();
        const visible = label.includes(query);
        tile.hidden = !visible;
        if (visible) {
          matches.push(tile);
          section.hidden = false;
        }
      }
    }
    emptyResults.hidden = matches.length > 0;
    return matches;
  }

  function openCard(tile) {
    const tab = document.getElementById(`workspace-${tile.dataset.open}-tab`);
    if (!changeTab(tab)) return;
    if (launcher.contains(tile)) {
      launcherTab.parentElement.hidden = true;
      cardSearch.value = '';
      filterCards();
      updateTabBar();
    }
    tab.focus();
  }

  for (const tile of document.querySelectorAll('[data-open]')) {
    tile.addEventListener('click', (event) => {
      if (tile.matches('a')) {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
      }
      openCard(tile);
    });
  }
  cardSearch.addEventListener('input', filterCards);
  cardSearch.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || !cardSearch.value.trim()) return;
    const matches = filterCards();
    const query = cardSearch.value.trim().toLowerCase();
    const tile = matches.find((item) => item.textContent.trim().toLowerCase() === query) ?? matches[0];
    if (tile) openCard(tile);
  });
  newTab.addEventListener('click', () => {
    if (changeTab(launcherTab)) cardSearch.focus();
  });

  const chatToggle = document.querySelector('[data-chat-toggle]');
  const chatSidebar = document.getElementById('chat-conversations');
  const conversations = Array.from(chatSidebar.querySelectorAll('[data-chat-conversation]'));
  const threads = document.querySelectorAll('[data-chat-thread]');
  const chatTitle = document.querySelector('[data-chat-title]');

  function showConversations(open) {
    chatSidebar.hidden = !open;
    chatToggle.setAttribute('aria-expanded', String(open));
    chatToggle.setAttribute('aria-label', open ? 'Hide conversations' : 'Show conversations');
    if (open) chatSidebar.querySelector('[aria-current]').focus();
    else chatToggle.focus();
  }

  chatToggle.addEventListener('click', () => showConversations(chatSidebar.hidden));
  chatSidebar.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') showConversations(false);
  });

  for (const conversation of conversations) {
    conversation.addEventListener('click', () => {
      for (const item of conversations) {
        if (item === conversation) item.setAttribute('aria-current', 'true');
        else item.removeAttribute('aria-current');
      }
      for (const thread of threads) {
        thread.hidden = thread.dataset.chatThread !== conversation.dataset.chatConversation;
      }
      chatTitle.textContent = conversation.textContent;
      showConversations(false);
    });
  }

  const chatDraft = document.querySelector('[data-chat-draft]');
  chatDraft.addEventListener('click', (event) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (activeTab !== standardTab && !changeTab(standardTab)) return;
    standard.openFromChat(chatDraft.dataset.chatDraft, !draft);
  });

  const expand = document.querySelector('[data-expand]');
  expand.addEventListener('click', () => {
    const expanded = expand.closest('.workspace-panels').classList.toggle('is-expanded');
    const label = expanded ? 'Restore workspace layout' : 'Expand workspace';
    expand.setAttribute('aria-pressed', String(expanded));
    expand.setAttribute('aria-label', label);
    expand.title = label;
  });

  filterCards();
  updateTabBar();

  function finishEditing() {
    const destination = tabs.find((tab) =>
      !tab.hasAttribute('data-edit') && tab.dataset.view === activeTab.dataset.view,
    );
    draft = undefined;
    activateTab(destination);
    destination.focus();
  }

  cancel.addEventListener('click', finishEditing);
  apply.addEventListener('click', () => {
    try {
      saved = readDraft(true);
      finishEditing();
    } catch (error) {
      showMessage(error.reason ?? error.message);
    }
  });

  search.addEventListener('input', filterRows);
  editor.addEventListener('input', () => {
    const content = editor.value.replace(/\n$/, '');
    find('[data-count]').textContent = count(editor.value ? content.split('\n').length : 0, 'line');
  });

  return {
    load(text, data) {
      saved = { text, data };
      standard.load(saved);
      if (activeTab.dataset.view) render();
    },
    showMessage(text) {
      showMessage(text);
      standard.fail(text);
    },
  };
}

async function loadWorkspace() {
  const workspace = mountWorkspace();

  if (location.protocol === 'file:') {
    workspace.showMessage('Open via the local HTTP preview to read this file.');
    return;
  }

  try {
    const response = await fetch('./workspace.yaml', { cache: 'no-store' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const text = await response.text();
    workspace.load(text, parseYaml(text));
  } catch (error) {
    workspace.showMessage(error.reason ?? 'Could not open workspace.yaml.');
  }
}

loadWorkspace();

function mountStandardFlow(getWorkingCopy, applyWorkingCopy) {
  const panel = document.querySelector('#workspace-standard-panel');
  const heading = panel.querySelector('[data-step-title]');
  const body = panel.querySelector('[data-step-content]');
  const status = panel.querySelector('[data-step-status]');
  const actions = panel.querySelector('[data-step-actions]');
  const versionLabel = document.querySelector('[data-workspace-version]');

  let baseline;
  let savedDraft;
  let review;
  let revision = 6;
  let started = false;
  const history = [];

  function titleOf(copy) {
    return typeof copy?.data?.title === 'string' ? copy.data.title : '';
  }

  function fields(pairs) {
    const list = document.createElement('dl');
    list.className = 'standard-facts';
    for (const [label, value] of pairs) {
      const field = document.createElement('div');
      const name = document.createElement('dt');
      const text = document.createElement('dd');
      name.textContent = label;
      text.textContent = value;
      field.append(name, text);
      list.append(field);
    }
    return list;
  }

  function diff(before, after) {
    return fields([
      ['Previous title', titleOf(before) || '(empty)'],
      ['Proposed title', titleOf(after) || '(empty)'],
    ]);
  }

  function screen(title, content, primary, secondary, note = '') {
    heading.textContent = title;
    body.replaceChildren(content);
    status.textContent = note;
    status.hidden = !note;
    actions.replaceChildren();
    actions.hidden = !primary;

    function button(action, isPrimary) {
      const element = document.createElement('button');
      element.type = 'button';
      if (isPrimary) element.className = 'is-primary';
      element.textContent = action.label;
      element.addEventListener('click', action.run);
      actions.append(element);
      return element;
    }

    if (secondary) button(secondary, false);
    return primary ? button(primary, true) : null;
  }

  function go(step) {
    step();
    heading.focus();
  }

  function draftPage() {
    const current = getWorkingCopy();
    const changed = titleOf(current) !== titleOf(baseline);
    const edit = {
      label: 'Edit draft',
      run: () => {
        started = true;
        go(editPage);
      },
    };

    if (changed) {
      screen('Draft', diff(baseline, current), {
        label: 'Continue to save',
        run: () => {
          started = true;
          go(savePage);
        },
      }, edit, 'Local change applied');
    } else {
      screen('Draft', fields([
        ['File', 'workspace.yaml'],
        ['Title', titleOf(current) || '(empty)'],
      ]), edit);
    }
  }

  function editPage() {
    const copy = getWorkingCopy();
    const original = titleOf(copy);
    const label = document.createElement('label');
    label.className = 'standard-field';
    label.textContent = 'Title';
    const input = document.createElement('input');
    input.type = 'text';
    input.value = original;
    label.append(input);

    const apply = screen('Edit draft', label, {
      label: 'Apply',
      run: () => {
        const data = { ...copy.data, title: input.value };
        applyWorkingCopy({ data, text: jsyaml.dump(data) });
        go(savePage);
      },
    }, {
      label: 'Cancel',
      run: () => go(draftPage),
    });
    apply.disabled = true;
    input.addEventListener('input', () => { apply.disabled = input.value === original; });
  }

  function savePage() {
    screen('Save draft', diff(baseline, getWorkingCopy()), {
      label: 'Save draft',
      run: () => {
        savedDraft = { copy: getWorkingCopy(), revision: ++revision };
        versionLabel.textContent = `Draft r${savedDraft.revision}`;
        go(diffPage);
      },
    }, {
      label: 'Back to edit',
      run: () => go(editPage),
    }, 'Local change applied');
  }

  function diffPage() {
    screen('Diff', diff(baseline, savedDraft.copy), {
      label: 'Prepare review',
      run: () => {
        review = { base: baseline, draft: savedDraft, check: 'pending' };
        go(verifyPage);
      },
    }, {
      label: 'Back to edit',
      run: () => go(editPage),
    }, `Saved draft r${savedDraft.revision}`);
  }

  function verifyPage() {
    const back = { label: 'Back to diff', run: () => go(diffPage) };
    const evidence = diff(review.base, review.draft.copy);
    if (review.check === 'failed') {
      screen('Verify', evidence, {
        label: 'Back to edit',
        run: () => go(editPage),
      }, null, 'Failed · Title is required');
      return;
    }

    const passed = review.check === 'passed';
    screen('Verify', evidence, passed ? {
      label: 'Continue to review',
      run: () => go(reviewPage),
    } : {
      label: 'Run verification',
      run: () => {
        review.check = titleOf(review.draft.copy).trim() ? 'passed' : 'failed';
        go(verifyPage);
      },
    }, back, passed
      ? 'Passed · Title is present'
      : `Review r${review.draft.revision} · Title is required`);
  }

  function reviewPage() {
    screen('Review', diff(review.base, review.draft.copy), {
      label: 'Accept',
      run: () => go(commitPage),
    }, {
      label: 'Reject',
      run: () => {
        screen('Review rejected', diff(review.base, review.draft.copy), {
          label: 'Back to draft',
          run: () => go(draftPage),
        });
        heading.focus();
      },
    }, `Review r${review.draft.revision} · Verification passed`);
  }

  function commitPage() {
    screen('Commit', diff(review.base, review.draft.copy), {
      label: 'Commit',
      run: () => {
        baseline = review.draft.copy;
        const version = `v${history.length}`;
        history.unshift({ version, copy: baseline });
        versionLabel.textContent = `State ${version}`;
        go(historyPage);
      },
    }, null, `Review r${review.draft.revision} accepted`);
  }

  function historyPage() {
    const list = document.createElement('ol');
    list.className = 'standard-history';
    for (const entry of history) {
      const item = document.createElement('li');
      const version = document.createElement('strong');
      const title = document.createElement('span');
      version.textContent = entry.version;
      title.textContent = titleOf(entry.copy) || '(empty)';
      item.append(version, title);
      list.append(item);
    }
    screen('History', list, {
      label: 'New draft',
      run: () => {
        versionLabel.textContent = 'Draft';
        go(draftPage);
      },
    });
  }

  return {
    load(copy) {
      if (!isGroup(copy.data) || Array.isArray(copy.data)) {
        this.fail('The standard workflow needs a YAML document with a title field.');
        return;
      }
      baseline = copy;
      history.push({ version: 'v0', copy });
      draftPage();
    },
    openFromChat(title, canApply) {
      if (baseline && !started && canApply && getWorkingCopy() === baseline) {
        started = true;
        const data = { ...baseline.data, title };
        applyWorkingCopy({ data, text: jsyaml.dump(data) });
        go(draftPage);
        return;
      }
      heading.focus();
    },
    fail(text) {
      const paragraph = document.createElement('p');
      paragraph.textContent = text;
      screen('Draft', paragraph);
    },
  };
}
