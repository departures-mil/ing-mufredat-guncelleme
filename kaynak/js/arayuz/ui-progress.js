/* Öğrenciye özel CEFR gözlemleri, sınav kanıtları ve gelişim özeti. */
(function () {
  const { $, $$, esc, icon, tx, modal, fmtDate, today } = UI;
  const levels = ['Pre-A1', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
  const areas = {
    Listening: ['listening', 'cefrListening'],
    Reading: ['reading', 'cefrReading'],
    'Spoken interaction': ['interaction', 'cefrSpeaking'],
    'Spoken production': ['production', 'cefrSpeaking'],
    Writing: ['writing', 'cefrWriting'],
  };
  const status = { achieved: 'cefrAchieved', practice: 'cefrPractice', pending: 'cefrPending' };
  const day = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : '';
  const pct = (sample) => Math.round(100 * sample.score / sample.max);
  const cut = (value, max) => {
    const chars = Array.from(String(value || '').replace(/\s+/g, ' ').trim());
    return chars.length > max ? chars.slice(0, max - 1).join('') + '…' : chars.join('');
  };

  function examEvidence(student, code) {
    const exams = Store.db.exams || {};
    const papers = new Map((exams.papers?.list || []).map((p) => [p.id, p]));
    const evidence = new Map();
    for (const [lid, exam] of Object.entries(student.exams || {})) {
      const scheme = exams.schemes?.[lid];
      if (student.off?.['ev_' + lid] || Store.cur('genel').levels.some((l) => l.id === lid && Store.lvOff(student, l))) continue;
      for (const [cid, record] of Object.entries(exam?.comps || {})) {
        const component = scheme?.comps?.find((c) => c.id === cid);
        if (component?.off || !Array.isArray(record?.outcomes)) continue;
        const paper = papers.get(record.paperId);
        for (const result of record.outcomes) {
          if (!result || result.level !== code || !Number.isFinite(result.max) || !Number.isFinite(result.score) ||
              result.max <= 0 || result.score < 0 || result.score > result.max) continue;
          const samples = evidence.get(result.outcome) || [];
          samples.push({ score: result.score, max: result.max, date: day(record.date), source: paper?.title || component?.name });
          evidence.set(result.outcome, samples);
        }
      }
    }
    for (const samples of evidence.values()) samples.sort((a, b) => b.date.localeCompare(a.date));
    return evidence;
  }

  function descriptors(student, code) {
    const lid = 'l' + levels.indexOf(code);
    const standard = DEFAULT_DATA.curriculum.levels.find((l) => l.id === lid);
    const current = Store.cur('genel').levels.find((l) => l.id === lid);
    const list = current?.cando?.length ? current.cando : standard?.cando || [];
    return list.filter((item) => Object.hasOwn(areas, item.area?.en)).map((item) => {
      const [id, skill] = areas[item.area.en];
      const record = student.cefr?.[code]?.[id];
      return { id, skill, area: item.area, text: item.text, record, state: record?.state === 'achieved' || record?.state === 'practice' ? record.state : 'pending' };
    });
  }

  function activeCourse(student) {
    const program = Store.progOf(student);
    const path = new Set(Store.pathLevels(student));
    return Store.cur(program).levels.filter((level, index) => path.has(index) && !Store.lvOff(student, level));
  }

  function initialLevel(student) {
    const recent = levels.map((code) => ({
      code,
      date: Object.values(student.cefr?.[code] || {}).map((row) => day(row?.date)).sort().at(-1) || '',
    })).sort((a, b) => b.date.localeCompare(a.date))[0];
    if (recent.date) return recent.code;
    if (Store.progOf(student) !== 'genel') return 'A1';
    const course = activeCourse(student);
    const focus = course.find((l) => !Store.levelAchieved(student, l)) || course.at(-1);
    return levels[Number(focus?.id?.match(/^l([0-6])$/)?.[1])] || 'A1';
  }

  function nextTopics(student, code, rows, evidence) {
    const ideas = [];
    const used = new Set();
    const add = (key, text, reason, itemId) => {
      if (!text || used.has(key) || ideas.length >= 3) return;
      used.add(key);
      ideas.push({ text, reason, itemId });
    };
    rows.filter((row) => row.state === 'practice')
      .sort((a, b) => day(b.record.date).localeCompare(day(a.record.date)))
      .forEach((row) => add(row.id, row.text, 'cefrPractice'));

    const threshold = Number(Store.db.config.scoring.passScore);
    const cutoff = threshold > 0 && threshold <= 100 ? threshold : 60;
    rows.filter((row) => row.state === 'pending' && evidence.has(row.skill))
      .sort((a, b) => pct(evidence.get(a.skill)[0]) - pct(evidence.get(b.skill)[0]))
      .forEach((row) => {
        const sample = evidence.get(row.skill)[0];
        if (pct(sample) < cutoff && (!sample.date || !row.record?.date || sample.date >= row.record.date)) {
          if (used.has(row.skill) || ideas.length >= 3) return;
          used.add(row.skill);
          add(row.id, row.text, 'cefrExamPractice');
        }
      });

    const program = Store.progOf(student);
    const course = activeCourse(student);
    const target = program === 'genel' ? course.find((l) => l.id === 'l' + levels.indexOf(code)) :
      course.find((l) => !Store.levelAchieved(student, l));
    if (target) {
      for (const module of Store.actMods(target, student)) {
        const topics = Store.actItems(module, student).filter((item) => item.kind !== 'c');
        const item = topics.find((topic) => student.marks?.[topic.id]?.s && !student.marks?.[topic.id]?.k) ||
          topics.find((topic) => !student.marks?.[topic.id]?.k);
        if (item) add(item.id, item.text, student.marks?.[item.id]?.s ? 'cefrPractice' : 'cefrCourseTopic', item.id);
      }
    }
    rows.filter((row) => row.state === 'pending').forEach((row) => add(row.id, row.text, 'cefrDiagnostic'));
    rows.filter((row) => row.state === 'achieved').forEach((row) => add(row.id, row.text, 'cefrRefresh'));
    return ideas;
  }

  function edit(student, code, row) {
    const rec = row.record || {};
    let saved = false;
    modal(esc(tx(row.area)) + ' · ' + code, '<p>' + esc(tx(row.text)) + '</p>' +
      '<label class="fl"><span>' + esc(t('status')) + '</span><select id="cefrState">' +
      Object.entries(status).map(([key, label]) => '<option value="' + key + '"' + (row.state === key ? ' selected' : '') + '>' + esc(t(label)) + '</option>').join('') +
      '</select></label><label class="fl"><span>' + esc(t('date')) + '</span><input id="cefrDate" type="date" value="' + (day(rec.date) || today()) + '"></label>' +
      '<label class="fl"><span>' + esc(t('cefrActivity')) + '</span><input id="cefrActivity" maxlength="160" value="' + esc(rec.source || '') + '"></label>', {
      onClose() { if (saved) UI.render(); },
      onOk(root) {
        const current = Store.db.students[student.id];
        if (!current || current.deleted) return;
        const state = $('#cefrState', root).value;
        const result = current.cefr?.[code] || {};
        const previous = result[row.id];
        const record = { state, date: day($('#cefrDate', root).value) || today(), source: $('#cefrActivity', root).value.trim() };
        if (!previous && state === 'pending') return;
        if (previous && previous.state === state && previous.date === record.date && previous.source === record.source) return;
        const { state: oldState, date, source } = previous || {};
        const prior = oldState ? [{ state: oldState, date, source }] : [];
        result[row.id] = { ...record, history: [...prior, ...(previous?.history || [])] };
        current.cefr = current.cefr || {};
        if (Object.keys(result).length) current.cefr[code] = result;
        else delete current.cefr[code];
        saved = true;
        Store.touch('student:' + student.id);
      },
    });
  }

  function createPlan(student, code, ideas) {
    const title = plainText(t('cefrNext')) + ' · ' + code;
    const custom = {};
    const items = ideas.map((idea) => {
      if (idea.itemId) return idea.itemId;
      const id = Store.uid('c');
      custom[id] = idea.text;
      return id;
    });
    const note = ideas.map((idea, i) => (i + 1) + '. ' + plainText(t(idea.reason)) + ' · ' +
      plainText(t(idea.reason === 'cefrDiagnostic' ? 'cefrDiagnosticGuide' : 'cefrPracticeGuide'))).join(' | ');
    const plan = Store.addPlan({
      name: student.name + ' · ' + title, prog: Store.progOf(student), students: [student.id], custom,
      lessons: [{ id: Store.uid('l'), title, date: '', time: '', minutes: 90, instructor: student.instructor || '', note, items }],
    });
    UI.go('plans', { pid: plan.id });
  }

  function report(student, code, rows, exams, ideas) {
    const c = DocModel.ctx({ lang: UI.lang() });
    const title = c.L('cefrReport');
    const progress = activeCourse(student).map((l) => Store.levelStats(student, l)).reduce((a, x) => ({ done: a.done + x.done, total: a.total + x.total }), { done: 0, total: 0 });
    const profile = Store.cur(Store.progOf(student));
    const previous = student.cefrReports?.[code];
    const snapshot = { date: today(), progress, outcomes: Object.fromEntries(rows.map((row) => {
      const sample = exams.get(row.skill)?.[0];
      return [row.id, { state: row.state, score: sample ? pct(sample) : null }];
    })) };
    const changes = rows.flatMap((row) => {
      const old = previous?.outcomes?.[row.id];
      if (!old) return [];
      const current = snapshot.outcomes[row.id];
      const before = [];
      if (old.state !== current.state) before.push(c.L(status[old.state]) + ' → ' + c.L(status[current.state]));
      if (old.score !== current.score) {
        const scoreLabel = (score) => score == null ? '—' : score + '%';
        before.push(scoreLabel(old.score) + ' → ' + scoreLabel(current.score));
      }
      return before.length ? [c.T(row.area) + ' · ' + before.join(' · ')] : [];
    });
    const formatProgress = (progress) => progress.total ? progress.done + ' / ' + progress.total : '—';
    if (previous?.progress && formatProgress(previous.progress) !== formatProgress(progress)) {
      changes.push(c.L('progress') + ' · ' + formatProgress(previous.progress) + ' → ' + formatProgress(progress));
    }
    const header = DocModel.header(c, title, code + ' · ' + c.date(today()));
    header.inst = cut(header.inst, 95);
    header.logo = /^data:image\/(png|jpeg|webp);base64,[a-z0-9+/=]+$/i.test(header.logo) ? header.logo : '';
    const blocks = [header, {
      t: 'kv', rows: [
        [c.L('fullName'), cut(student.name, 95)], [c.L('studentNo'), cut(student.no, 28) || '—'],
        [c.L('program'), cut(c.T(profile.title), 90)], [c.L('instructor'), cut(student.instructor, 70) || '—'],
        [c.L('startDate'), c.date(day(student.start)) || '—'], [c.L('progress'), formatProgress(progress)],
      ],
    }, {
      t: 'table',
      cols: [
        { label: c.L('cefrOutcome'), w: 49 }, { label: c.L('cefrObservation'), w: 27 }, { label: c.L('cefrExamEvidence'), w: 24 },
      ],
      rows: rows.map((row) => {
        const sample = exams.get(row.skill)?.[0];
        return { type: 'row', cells: [
          { text: cut(c.T(row.area), 55), bold: true, sub: cut(c.T(row.text), 160) },
          { text: c.L(status[row.state]), sub: [c.date(day(row.record?.date)), cut(row.record?.source, 55)].filter(Boolean).join(' · ') },
          { text: sample ? pct(sample) + '%' : '—', sub: sample ? [c.date(sample.date), cut(c.T(sample.source), 48)].filter(Boolean).join(' · ') : '' },
        ] };
      }),
    }, { t: 'h2', text: c.L('cefrCompare') + (previous ? ' · ' + c.date(previous.date) : '') }, {
      t: 'p', text: previous ? changes.join(' | ') || c.L('cefrNoChanges') : c.L('cefrNoPrevious'),
    }, { t: 'h2', text: c.L('cefrNext') }, {
      t: 'list', items: ideas.map((item) => ({ text: cut(c.T(item.text), 170) + ' · ' + c.L(item.reason) })),
    }];
    return { title, snapshot, html: RenderHTML({ lang: c.lang, title, blocks }) };
  }

  UI.studentProgressTab = (el, student, route) => {
    if (route.cefrStudent !== student.id) {
      route.cefrLevel = undefined;
      route.cefrStudent = student.id;
    }
    const code = route.cefrLevel || initialLevel(student);
    const rows = descriptors(student, code);
    const exams = examEvidence(student, code);
    const ideas = nextTopics(student, code, rows, exams);
    const caption = (sample) => [fmtDate(sample.date), tx(sample.source) || t('nav_exams')].filter(Boolean).join(' · ');
    const states = { achieved: 'achieved', practice: 'inProgress', pending: 'notStarted' };
    el.innerHTML = '<section class="card"><div class="ph-row"><h3>' + esc(t('cefrMap')) + '</h3><div class="tools">' +
      '<label class="fl in"><span>' + esc(t('level')) + '</span><select id="cefrLevel">' +
      levels.map((level) => '<option' + (level === code ? ' selected' : '') + '>' + level + '</option>').join('') +
      '</select></label><button type="button" class="btn" id="cefrReport">' + icon('file') + ' ' + esc(t('cefrReport')) +
      '</button></div></div><p class="muted sm">' + esc(t('cefrMapHelp')) + '</p>' +
      '<div class="tbl"><table class="t"><thead><tr>' + ['cefrOutcome', 'cefrObservation', 'cefrExamEvidence'].map((key) => '<th scope="col">' + esc(t(key)) + '</th>').join('') +
      '</tr></thead><tbody>' + rows.map((row, i) => {
        const samples = exams.get(row.skill) || [];
        const observed = [fmtDate(day(row.record?.date)), row.record?.source].filter(Boolean).join(' · ');
        const history = row.record?.history || [];
        const historyHtml = history.length ? '<details><summary>' + esc(t('cefrHistory')) + '</summary><ul>' +
          history.map((entry) => '<li>' + esc([fmtDate(day(entry.date)), t(status[entry.state] || status.pending), entry.source].filter(Boolean).join(' · ')) + '</li>').join('') + '</ul></details>' : '';
        return '<tr><th scope="row"><b>' + esc(tx(row.area)) + '</b><small class="blk">' + esc(tx(row.text)) + '</small></th><td>' +
          '<button type="button" class="btn sm" data-cefr-edit="' + i + '"><span class="stchip st-' + states[row.state] + '">' +
          esc(t(status[row.state])) + '</span> ' + icon('edit') + '</button><small class="muted blk">' + esc(observed) + '</small>' + historyHtml + '</td>' +
          '<td>' + (samples.length ? '<details><summary>' + pct(samples[0]) + '% · ' + esc(caption(samples[0])) + '</summary><ul>' +
          samples.map((sample) => '<li>' + sample.score + ' / ' + sample.max + ' · ' + esc(caption(sample)) + '</li>').join('') + '</ul></details>' : '—') + '</td></tr>';
      }).join('') + '</tbody></table></div></section>' +
      '<section class="card"><div class="ph-row"><h3>' + esc(t('cefrNext')) + '</h3>' +
      (ideas.length ? '<button type="button" class="btn pri" id="cefrPlan">' + icon('cal') + ' ' + esc(t('cefrMakePlan')) + '</button>' : '') +
      '</div><ol id="cefrTopics">' + ideas.map((idea) => '<li><b>' + esc(tx(idea.text)) + '</b><small class="muted blk">' +
        esc(t(idea.reason)) + '</small><small class="blk">' +
        esc(t(idea.reason === 'cefrDiagnostic' ? 'cefrDiagnosticGuide' : 'cefrPracticeGuide')) + '</small></li>').join('') + '</ol></section>';
    if (ideas.length) $('#cefrPlan', el).onclick = () => createPlan(student, code, ideas);
    $('#cefrLevel', el).onchange = (event) => { route.cefrLevel = event.target.value; UI.keepPos(UI.render); $('#cefrLevel')?.focus(); };
    $$('[data-cefr-edit]', el).forEach((button) => { button.onclick = () => { route.cefrLevel = code; edit(student, code, rows[+button.dataset.cefrEdit]); }; });
    $('#cefrReport', el).onclick = () => {
      const { title, html, snapshot } = report(student, code, rows, exams, ideas);
      const actions = '<button type="button" class="btn" id="cefrSaveReport">' + icon('check') + ' ' + esc(t('cefrSaveReport')) +
        '</button><button type="button" class="btn" id="cefrPrint">' + icon('print') + ' ' + esc(t('print')) +
        '</button><button type="button" class="btn pri" id="cefrPdf">' + icon('file') + ' ' + esc(t('savePdf')) + '</button>';
      const preview = modal(esc(title), '<iframe class="pframe" title="' + esc(title) + '" sandbox=""></iframe>', { wide: true, cls: 'pv', foot: actions, noFocus: true });
      $('iframe', preview.el).srcdoc = html;
      $('#cefrSaveReport', preview.el).onclick = (event) => {
        const current = Store.db.students[student.id];
        if (!current || current.deleted) return;
        current.cefrReports = current.cefrReports || {};
        current.cefrReports[code] = snapshot;
        Store.touch('student:' + current.id);
        event.currentTarget.disabled = true;
        UI.toast(t('cefrReportSaved'));
      };
      const doOutput = async (button, action) => {
        button.disabled = true;
        try { await action(); } catch (error) { UI.toast(error.message || String(error), 'err'); }
        finally { button.disabled = false; }
      };
      $('#cefrPrint', preview.el).onclick = (e) => doOutput(e.currentTarget, () => Platform.printHtml(html, { title }));
      $('#cefrPdf', preview.el).onclick = (e) => doOutput(e.currentTarget, async () => {
        const name = cut(student.name, 70).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_');
        const result = await Platform.savePdf(html, 'CEFR-' + code + '-' + (name || 'student') + '.pdf', {});
        if (result && result !== 'web-print' && result !== 'android-print') UI.toast(t('pdfSaved'));
      });
    };
  };
})();
