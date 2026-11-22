(function () {
  /* 예전 버전이 관리자 브라우저에 회차를 저장하던 자리입니다. 서버로 옮긴 뒤 지웁니다. */
  var LEGACY_KEY = "ncodelab-vod-v2";
  var baseCourses = null;
  var account = null;
  var enrollmentCache = [];
  var progressCache = {};
  var memberProgressCache = [];
  var userCache = [];
  var videoCache = {};
  var lessonCache = [];
  var coursePageCache = {};
  var catalogReady = false;
  var catalogCache = [];

  function normalizeEmail(email) {
    return String(email || "").trim().toLowerCase();
  }

  function isEmail(value) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
  }

  function legacyLessons() {
    try {
      var raw = localStorage.getItem(LEGACY_KEY);
      var data = raw ? JSON.parse(raw) : null;
      return data && Array.isArray(data.customLessons) ? data.customLessons : [];
    } catch (error) {
      return [];
    }
  }

  function forgetLegacy() {
    try {
      localStorage.removeItem(LEGACY_KEY);
    } catch (error) {
      return;
    }
  }

  function copyCourse(course) {
    var copy = {};
    Object.keys(course).forEach(function (key) {
      copy[key] = course[key];
    });
    if (course.goals) copy.goals = course.goals.slice();
    if (course.thumbLines) copy.thumbLines = course.thumbLines.slice();
    copy.chapters = (course.chapters || []).map(function (chapter) {
      return {
        title: chapter.title,
        lessons: (chapter.lessons || []).map(function (lesson) {
          var item = {};
          Object.keys(lesson).forEach(function (key) {
            item[key] = lesson[key];
          });
          return item;
        })
      };
    });
    return copy;
  }

  function copyCourses(list) {
    return (list || []).map(copyCourse);
  }

  function ensureBase() {
    if (baseCourses || !window.VodCatalog) return;
    baseCourses = copyCourses(window.VodCatalog.courses);
  }

  function applyLibrary() {
    ensureBase();
    if (!baseCourses || !window.VodCatalog) return;
    var courses = copyCourses(catalogReady ? catalogCache : baseCourses);
    if (!catalogReady) lessonCache.forEach(function (item) {
      var course = null;
      courses.forEach(function (entry) {
        if (entry.id === item.courseId) course = entry;
      });
      if (!course) return;
      var chapter = null;
      course.chapters.forEach(function (entry) {
        if (entry.title === item.chapterTitle) chapter = entry;
      });
      if (!chapter) {
        chapter = { title: item.chapterTitle, lessons: [] };
        course.chapters.push(chapter);
      }
      var meta = videoCache[item.id];
      chapter.lessons.push({
        id: item.id,
        title: item.title,
        seconds: meta && meta.seconds ? meta.seconds : 0,
        summary: item.summary,
        custom: true
      });
    });
    courses.forEach(function (course) {
      var page = catalogReady ? null : coursePageCache[course.id];
      if (page) {
        if (page.title) course.title = page.title;
        if (page.summary) course.summary = page.summary;
        if (page.audience) course.audience = page.audience;
        if (page.category) course.category = page.category;
        if (page.goals && page.goals.length) course.goals = page.goals.slice();
        if (page.thumbLines && page.thumbLines.length) course.thumbLines = page.thumbLines.slice();
        course.coverUrl = page.coverUrl || "";
      }
      course.chapters.forEach(function (chapter) {
        chapter.lessons.forEach(function (lesson) {
          var meta = videoCache[lesson.id];
          if (meta && meta.seconds) lesson.seconds = meta.seconds;
          if (meta) lesson.video = "remote:" + lesson.id;
        });
      });
    });
    var live = window.VodCatalog.courses;
    live.splice(0, live.length);
    courses.forEach(function (course) { live.push(course); });
  }

  function api(path, options) {
    var settings = options || {};
    settings.credentials = "same-origin";
    settings.headers = settings.headers || {};
    if (settings.body && typeof settings.body !== "string") {
      settings.headers["Content-Type"] = "application/json";
      settings.body = JSON.stringify(settings.body);
    }
    return fetch(path, settings).then(function (response) {
      return response.json().catch(function () {
        return { ok: false, message: "서버에 연결하지 못했습니다. 서버 주소로 페이지를 열어 주세요." };
      });
    }).catch(function () {
      return { ok: false, message: "서버에 연결하지 못했습니다. 서버 주소로 페이지를 열어 주세요." };
    });
  }

  function applySession(data) {
    account = data && data.user ? data.user : null;
    enrollmentCache = data && data.enrollments ? data.enrollments : [];
    progressCache = {};
    memberProgressCache = data && data.memberProgress ? data.memberProgress : [];
    userCache = data && data.users ? data.users : [];
    videoCache = {};
    lessonCache = data && data.lessons ? data.lessons : [];
    coursePageCache = {};
    (data && data.courses ? data.courses : []).forEach(function (row) {
      coursePageCache[row.id] = row;
    });
    catalogReady = !!(data && Array.isArray(data.catalog));
    catalogCache = catalogReady ? data.catalog : [];
    (data && data.videos ? data.videos : []).forEach(function (row) {
      videoCache[row.lessonId] = row;
    });
    (data && data.progress ? data.progress : []).forEach(function (row) {
      progressCache[row.courseId] = {
        completed: row.completed || [],
        positions: row.positions || {},
        lastLesson: row.lastLesson || "",
        updatedAt: row.updatedAt || 0
      };
    });
  }

  function fetchCatalog(fresh) {
    var path = "/api/catalog" + (fresh ? "?t=" + Date.now() : "");
    var settings = { credentials: "same-origin", cache: fresh ? "reload" : "no-store" };
    return fetch(path, settings).then(function (response) {
      return response.json().catch(function () {
        return { ok: false, message: "서버에 연결하지 못했습니다. 서버 주소로 페이지를 열어 주세요." };
      });
    }).catch(function () {
      return { ok: false, message: "서버에 연결하지 못했습니다. 서버 주소로 페이지를 열어 주세요." };
    });
  }

  function refresh(fresh) {
    var sessionPath = "/api/session";
    if (/(^|\/)admin\.html$/.test(location.pathname)) sessionPath += "?scope=admin";
    return Promise.all([api(sessionPath), fetchCatalog(fresh)]).then(function (parts) {
      var data = parts[0] && parts[0].ok ? parts[0] : {};
      var catalog = parts[1];
      if (catalog && catalog.ok && Array.isArray(catalog.catalog)) data.catalog = catalog.catalog;
      else if (catalogCache.length) data.catalog = catalogCache.slice();
      applySession(data);
      var legacy = requireAdmin() ? legacyLessons() : [];
      if (!legacy.length) return data;
      return api("/api/lessons/import", { method: "POST", body: { lessons: legacy } }).then(function (result) {
        if (!result.ok) return data;
        forgetLegacy();
        return refresh(true);
      });
    });
  }

  function getStudent() {
    return account;
  }

  function requireAdmin() {
    var user = getStudent();
    return !!(user && user.role === "admin");
  }

  function register(name, email, phone, password) {
    var trimmed = String(name || "").trim().replace(/\s+/g, " ");
    var mail = normalizeEmail(email);
    var digits = String(phone || "").replace(/\D/g, "");
    var pass = String(password || "");
    if (trimmed.length < 2) return Promise.resolve({ ok: false, message: "이름은 두 글자 이상 입력해 주세요." });
    if (trimmed.length > 20) return Promise.resolve({ ok: false, message: "이름은 20자 안으로 입력해 주세요." });
    if (!isEmail(mail)) return Promise.resolve({ ok: false, message: "이메일 형식을 확인해 주세요." });
    if (!/^01[016789]\d{7,8}$/.test(digits)) return Promise.resolve({ ok: false, message: "전화번호를 올바르게 입력해 주세요. 예: 010-1234-5678" });
    if (pass.length < 8) return Promise.resolve({ ok: false, message: "비밀번호는 8자 이상 입력해 주세요." });
    return api("/api/register", { method: "POST", body: { name: trimmed, email: mail, phone: digits, password: pass } }).then(function (data) {
      if (!data.ok) return data;
      return refresh().then(function () { return { ok: true }; });
    });
  }

  function login(email, password) {
    var mail = normalizeEmail(email);
    var pass = String(password || "");
    if (!mail || !pass) return Promise.resolve({ ok: false, message: "이메일과 비밀번호를 입력해 주세요." });
    return api("/api/login", { method: "POST", body: { email: mail, password: pass } }).then(function (data) {
      if (!data.ok) return data;
      return refresh().then(function () { return { ok: true }; });
    });
  }

  function logout() {
    account = null;
    enrollmentCache = [];
    progressCache = {};
    memberProgressCache = [];
    userCache = [];
    return api("/api/logout", { method: "POST", body: {} });
  }

  function getProgress(courseId) {
    var row = progressCache[courseId];
    if (!row) return { completed: [], positions: {}, lastLesson: "", updatedAt: 0 };
    return {
      completed: row.completed || [],
      positions: row.positions || {},
      lastLesson: row.lastLesson || "",
      updatedAt: row.updatedAt || 0
    };
  }

  function rememberProgress(courseId, row, keepalive) {
    progressCache[courseId] = row;
    return api("/api/progress/" + encodeURIComponent(courseId), {
      method: "PUT",
      keepalive: !!keepalive,
      body: {
        completed: row.completed,
        positions: row.positions,
        lastLesson: row.lastLesson
      }
    });
  }

  function memberProgressRows(userId) {
    return memberProgressCache.filter(function (row) { return row.userId === userId; });
  }

  function memberCourseProgress(userId, courseId) {
    var found = null;
    memberProgressCache.forEach(function (row) {
      if (row.userId === userId && row.courseId === courseId) found = row;
    });
    return found || { completed: [], lastLesson: "", updatedAt: 0 };
  }

  function courseState(course) {
    var lessons = window.VodCatalog.lessonsOf(course);
    var progress = getProgress(course.id);
    var valid = {};
    lessons.forEach(function (lesson) { valid[lesson.id] = true; });
    var completed = progress.completed.filter(function (id) { return valid[id]; });
    return {
      lessons: lessons,
      completed: completed,
      done: completed.length,
      total: lessons.length,
      percent: lessons.length ? Math.round((completed.length / lessons.length) * 100) : 0,
      lastLesson: valid[progress.lastLesson] ? progress.lastLesson : "",
      updatedAt: progress.updatedAt,
      positions: progress.positions
    };
  }

  /* keepalive는 페이지를 떠날 때도 요청이 끝까지 가도록 합니다. */
  function savePosition(courseId, lessonId, seconds, keepalive) {
    var user = getStudent();
    if (!user || !canWatch(courseId)) return;
    var row = getProgress(courseId);
    row.positions[lessonId] = Math.max(0, Math.floor(seconds || 0));
    row.lastLesson = lessonId;
    row.updatedAt = Date.now();
    rememberProgress(courseId, row, keepalive);
  }

  function markComplete(courseId, lessonId) {
    var user = getStudent();
    if (!user || !canWatch(courseId)) return;
    var row = getProgress(courseId);
    if (row.completed.indexOf(lessonId) === -1) row.completed.push(lessonId);
    row.lastLesson = lessonId;
    row.updatedAt = Date.now();
    rememberProgress(courseId, row);
  }

  function clearProgress() {
    if (!getStudent()) return Promise.resolve({ ok: false });
    progressCache = {};
    return api("/api/progress", { method: "DELETE" });
  }

  function resumePoint(course) {
    var state = courseState(course);
    var lessons = state.lessons;
    if (!lessons.length) return { lesson: null, label: "강의 보기" };
    var last = null;
    lessons.forEach(function (lesson) {
      if (lesson.id === state.lastLesson) last = lesson;
    });
    if (last && state.completed.indexOf(last.id) === -1) return { lesson: last, label: "이어보기" };
    var nextIncomplete = null;
    lessons.forEach(function (lesson) {
      if (!nextIncomplete && state.completed.indexOf(lesson.id) === -1) nextIncomplete = lesson;
    });
    if (nextIncomplete) return { lesson: nextIncomplete, label: state.done > 0 ? "이어보기" : "첫 회차 보기" };
    return { lesson: lessons[0], label: "처음부터 다시 보기" };
  }

  function resumeCourse() {
    var rows = window.VodCatalog.courses.map(function (course) {
      return { course: course, state: courseState(course) };
    }).filter(function (item) {
      return item.state.lastLesson || item.state.done > 0;
    }).sort(function (a, b) {
      return b.state.updatedAt - a.state.updatedAt;
    });
    if (!rows.length) return null;
    var open = null;
    rows.forEach(function (item) {
      if (!open && item.state.done < item.state.total) open = item;
    });
    var picked = open || rows[0];
    return { course: picked.course, state: picked.state, point: resumePoint(picked.course) };
  }

  function summary() {
    var completedLessons = 0;
    var totalLessons = 0;
    var started = 0;
    var finishedCourses = 0;
    window.VodCatalog.courses.forEach(function (course) {
      var state = courseState(course);
      totalLessons += state.total;
      completedLessons += state.done;
      if (state.total && state.done >= state.total) finishedCourses += 1;
      else if (state.done > 0 || state.lastLesson) started += 1;
    });
    return {
      completedLessons: completedLessons,
      totalLessons: totalLessons,
      started: started,
      finishedCourses: finishedCourses,
      remaining: Math.max(0, totalLessons - completedLessons)
    };
  }

  function enrollmentRow(courseId) {
    var user = getStudent();
    if (!user) return null;
    var found = null;
    enrollmentCache.forEach(function (item) {
      if (item.userId === user.id && item.courseId === courseId) found = item;
    });
    return found;
  }

  function enrollmentStatus(courseId) {
    var row = enrollmentRow(courseId);
    return row ? row.status : "";
  }

  function enrollmentFor(courseId) {
    var row = enrollmentRow(courseId);
    if (!row) return null;
    return {
      status: row.status,
      accessStart: row.accessStart || 0,
      accessEnd: row.accessEnd || 0
    };
  }

  function accessState(courseId) {
    var user = getStudent();
    if (!user) return "guest";
    if (user.role === "admin") return "admin";
    var row = enrollmentRow(courseId);
    if (!row) return "none";
    if (row.status !== "approved") return row.status;
    var now = Date.now();
    if (row.accessStart && now < row.accessStart) return "scheduled";
    if (row.accessEnd && now > row.accessEnd) return "expired";
    return "approved";
  }

  function canWatch(courseId) {
    var access = accessState(courseId);
    return access === "admin" || access === "approved";
  }

  function applyCourse(courseId) {
    var user = getStudent();
    if (!user) return Promise.resolve({ ok: false, message: "로그인 후 수강 신청할 수 있습니다." });
    if (user.role === "admin") return Promise.resolve({ ok: false, message: "관리자 계정은 승인 없이 영상을 볼 수 있습니다." });
    if (!window.VodCatalog.byId(courseId)) return Promise.resolve({ ok: false, message: "강의를 찾을 수 없습니다." });
    return api("/api/enrollments", { method: "POST", body: { courseId: courseId } }).then(function (data) {
      return refresh().then(function () { return data; });
    });
  }

  function listEnrollments() {
    if (!requireAdmin()) return [];
    return enrollmentCache.map(function (row) {
      var course = window.VodCatalog.byId(row.courseId);
      return {
        id: row.id,
        userId: row.userId,
        courseId: row.courseId,
        status: row.status,
        createdAt: row.createdAt,
        reviewedAt: row.reviewedAt || 0,
        accessStart: row.accessStart || 0,
        accessEnd: row.accessEnd || 0,
        name: row.name || "알 수 없음",
        email: row.email || "",
        courseTitle: course ? course.title : "삭제된 강의"
      };
    }).sort(function (a, b) { return b.createdAt - a.createdAt; });
  }

  function setEnrollment(id, status, period) {
    if (!requireAdmin()) return Promise.resolve({ ok: false, message: "관리자만 수강 신청을 처리할 수 있습니다." });
    if (status !== "approved" && status !== "rejected") return Promise.resolve({ ok: false, message: "처리할 수 없는 상태입니다." });
    var body = { status: status };
    if (period) {
      body.accessStart = period.accessStart || "";
      body.accessEnd = period.accessEnd || "";
    }
    return api("/api/enrollments/" + encodeURIComponent(id), { method: "PATCH", body: body }).then(function (data) {
      if (!data.ok) return data;
      return refresh().then(function () { return { ok: true }; });
    });
  }

  function grantEnrollment(userId, courseId, period) {
    if (!requireAdmin()) return Promise.resolve({ ok: false, message: "관리자만 수강을 승인할 수 있습니다." });
    return api("/api/admin/enrollments", {
      method: "POST",
      body: {
        userId: userId,
        courseId: courseId,
        accessStart: period && period.accessStart ? period.accessStart : "",
        accessEnd: period && period.accessEnd ? period.accessEnd : ""
      }
    }).then(function (data) {
      if (!data.ok) return data;
      return refresh().then(function () { return { ok: true }; });
    });
  }

  function setUserRole(userId, role) {
    if (!requireAdmin()) return Promise.resolve({ ok: false, message: "관리자만 회원 권한을 바꿀 수 있습니다." });
    if (role !== "admin" && role !== "student") return Promise.resolve({ ok: false, message: "바꿀 수 없는 권한입니다." });
    return api("/api/users/" + encodeURIComponent(userId), { method: "PATCH", body: { role: role } }).then(function (data) {
      if (!data.ok) return data;
      return refresh().then(function () { return { ok: true }; });
    });
  }

  function deleteUser(userId) {
    if (!requireAdmin()) return Promise.resolve({ ok: false, message: "관리자만 회원을 삭제할 수 있습니다." });
    return api("/api/users/" + encodeURIComponent(userId), { method: "DELETE" }).then(function (data) {
      if (!data.ok) return data;
      return refresh().then(function () { return { ok: true }; });
    });
  }

  function listUsers() {
    if (!requireAdmin()) return [];
    return userCache;
  }

  function readDuration(file) {
    return new Promise(function (resolve) {
      var url = URL.createObjectURL(file);
      var video = document.createElement("video");
      var done = false;
      function finish(seconds) {
        if (done) return;
        done = true;
        URL.revokeObjectURL(url);
        resolve(seconds);
      }
      video.preload = "metadata";
      video.onloadedmetadata = function () {
        var seconds = Math.round(video.duration || 0);
        finish(isFinite(seconds) ? seconds : 0);
      };
      video.onerror = function () { finish(0); };
      setTimeout(function () { finish(0); }, 4000);
      video.src = url;
    });
  }

  function videoMeta(lessonId) {
    return videoCache[lessonId] || null;
  }

  function isCustomLesson(lessonId) {
    return lessonCache.some(function (item) { return item.id === lessonId; });
  }

  function knownLesson(lessonId) {
    var found = false;
    if (!window.VodCatalog) return false;
    window.VodCatalog.courses.forEach(function (course) {
      window.VodCatalog.lessonsOf(course).forEach(function (lesson) {
        if (lesson.id === lessonId) found = true;
      });
    });
    return found;
  }

  function getVideoUrl(lessonId) {
    if (!videoMeta(lessonId)) return Promise.resolve("");
    return api("/api/videos/" + encodeURIComponent(lessonId) + "/url").then(function (data) {
      return data && data.url ? data.url : "";
    });
  }

  function saveVideo(lessonId, file) {
    if (!requireAdmin()) return Promise.resolve({ ok: false, message: "관리자만 영상을 올릴 수 있습니다." });
    if (!file) return Promise.resolve({ ok: false, message: "영상 파일을 선택해 주세요." });
    if (!knownLesson(lessonId)) return Promise.resolve({ ok: false, message: "회차를 찾을 수 없습니다." });
    var contentType = file.type && file.type.indexOf("video/") === 0 ? file.type : "video/mp4";
    return readDuration(file).then(function (seconds) {
      return api("/api/videos/" + encodeURIComponent(lessonId) + "/upload", {
        method: "POST",
        body: {
          fileName: file.name,
          contentType: contentType,
          size: file.size || 0,
          seconds: seconds
        }
      }).then(function (ticket) {
        if (!ticket.ok) return ticket;
        contentType = ticket.contentType || contentType;
        return fetch(ticket.uploadUrl, {
          method: "PUT",
          headers: { "Content-Type": contentType },
          body: file
        }).then(function (response) {
          if (!response.ok) return { ok: false, message: "영상 저장소에 올리지 못했습니다." };
          return api("/api/videos/" + encodeURIComponent(lessonId) + "/complete", {
            method: "POST",
            body: {
              fileName: file.name,
              contentType: contentType,
              size: file.size || 0,
              seconds: seconds,
              key: ticket.key
            }
          });
        });
      }).then(function (result) {
        if (!result.ok) return result;
        return refresh().then(function () {
          applyLibrary();
          return { ok: true };
        });
      });
    }).catch(function () {
      return { ok: false, message: "영상을 저장하지 못했습니다." };
    });
  }

  function removeVideo(lessonId) {
    if (!requireAdmin()) return Promise.resolve({ ok: false, message: "관리자만 영상을 지울 수 있습니다." });
    return api("/api/videos/" + encodeURIComponent(lessonId), { method: "DELETE" }).then(function (result) {
      delete videoCache[lessonId];
      applyLibrary();
      return refresh().then(function () {
        applyLibrary();
        return result.ok ? { ok: true } : result;
      });
    });
  }

  function lessonInCatalog(lessonId) {
    var found = false;
    if (!window.VodCatalog) return false;
    window.VodCatalog.courses.forEach(function (course) {
      (course.chapters || []).forEach(function (chapter) {
        (chapter.lessons || []).forEach(function (lesson) {
          if (lesson.id === lessonId) found = true;
        });
      });
    });
    return found;
  }

  function placeLesson(input, id) {
    if (!id || lessonInCatalog(id) || !window.VodCatalog) return;
    var course = null;
    window.VodCatalog.courses.forEach(function (item) {
      if (item.id === input.courseId) course = item;
    });
    if (!course) return;
    if (!course.chapters) course.chapters = [];
    var chapter = null;
    course.chapters.forEach(function (entry) {
      if (entry.title === input.chapterTitle) chapter = entry;
    });
    if (!chapter) {
      chapter = { title: input.chapterTitle, lessons: [] };
      course.chapters.push(chapter);
    }
    chapter.lessons.push({
      id: id,
      title: input.title,
      summary: input.summary || "",
      seconds: 0,
      listed: false
    });
  }

  function placeChapter(courseId, title) {
    if (!title || !window.VodCatalog) return;
    var course = null;
    window.VodCatalog.courses.forEach(function (item) {
      if (item.id === courseId) course = item;
    });
    if (!course) return;
    if (!course.chapters) course.chapters = [];
    var exists = false;
    course.chapters.forEach(function (entry) {
      if (entry.title === title) exists = true;
    });
    if (!exists) course.chapters.push({ title: title, lessons: [] });
  }

  function patchLessonListed(lessonId, listed) {
    if (!window.VodCatalog) return;
    window.VodCatalog.courses.forEach(function (course) {
      (course.chapters || []).forEach(function (chapter) {
        (chapter.lessons || []).forEach(function (lesson) {
          if (lesson.id === lessonId) lesson.listed = !!listed;
        });
      });
    });
  }

  function addLesson(input) {
    if (!requireAdmin()) return Promise.resolve({ ok: false, message: "관리자만 회차를 추가할 수 있습니다." });
    return api("/api/lessons", {
      method: "POST",
      body: {
        courseId: input.courseId,
        chapterTitle: input.chapterTitle,
        title: input.title,
        summary: input.summary
      }
    }).then(function (created) {
      if (!created.ok) return created;
      return refresh(true).then(function () {
        applyLibrary();
        placeLesson(input, created.id);
        return { ok: true, id: created.id };
      });
    });
  }

  function createCourse(input) {
    if (!requireAdmin()) return Promise.resolve({ ok: false, message: "관리자만 강의를 추가할 수 있습니다." });
    return api("/api/courses", {
      method: "POST",
      body: {
        title: input.title,
        summary: input.summary,
        audience: input.audience,
        category: input.category,
        goals: input.goals,
        thumbLines: input.thumbLines,
        tone: input.tone
      }
    }).then(function (result) {
      if (!result.ok) return result;
      return refresh(true).then(function () {
        applyLibrary();
        return { ok: true, id: result.id };
      });
    });
  }

  function deleteCourse(courseId) {
    if (!requireAdmin()) return Promise.resolve({ ok: false, message: "관리자만 강의를 삭제할 수 있습니다." });
    return api("/api/courses/" + encodeURIComponent(courseId), { method: "DELETE" }).then(function (result) {
      if (!result.ok) return result;
      return refresh(true).then(function () {
        applyLibrary();
        return { ok: true };
      });
    });
  }

  function saveCoursePage(courseId, input) {
    if (!requireAdmin()) return Promise.resolve({ ok: false, message: "관리자만 강의 소개를 수정할 수 있습니다." });
    return api("/api/courses/" + encodeURIComponent(courseId), {
      method: "PATCH",
      body: {
        title: input.title,
        summary: input.summary,
        audience: input.audience,
        category: input.category,
        goals: input.goals,
        thumbLines: input.thumbLines,
        tone: input.tone
      }
    }).then(function (result) {
      if (!result.ok) return result;
      return refresh(true).then(function () {
        applyLibrary();
        return { ok: true };
      });
    });
  }

  function imageType(file) {
    if (!file) return "";
    if (file.type === "image/jpeg" || file.type === "image/png" || file.type === "image/webp") return file.type;
    var name = String(file.name || "");
    if (/\.jpe?g$/i.test(name)) return "image/jpeg";
    if (/\.png$/i.test(name)) return "image/png";
    if (/\.webp$/i.test(name)) return "image/webp";
    return "";
  }

  function shrinkCover(file) {
    if (!imageType(file) || !window.URL || !document.createElement) return Promise.resolve(file);
    return new Promise(function (resolve) {
      var url = URL.createObjectURL(file);
      var image = new Image();
      image.onload = function () {
        var maxEdge = 1200;
        var longest = Math.max(image.width || 1, image.height || 1);
        var scale = Math.min(1, maxEdge / longest);
        var width = Math.max(1, Math.round((image.width || 1) * scale));
        var height = Math.max(1, Math.round((image.height || 1) * scale));
        var canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        var context = canvas.getContext("2d");
        if (!context) {
          URL.revokeObjectURL(url);
          resolve(file);
          return;
        }
        context.drawImage(image, 0, 0, width, height);
        URL.revokeObjectURL(url);
        canvas.toBlob(function (blob) {
          if (!blob || blob.size >= file.size) {
            resolve(file);
            return;
          }
          resolve(new File([blob], "cover.webp", { type: "image/webp" }));
        }, "image/webp", 0.82);
      };
      image.onerror = function () {
        URL.revokeObjectURL(url);
        resolve(file);
      };
      image.src = url;
    });
  }

  function saveCourseCover(courseId, file) {
    if (!requireAdmin()) return Promise.resolve({ ok: false, message: "관리자만 이미지를 올릴 수 있습니다." });
    if (!file) return Promise.resolve({ ok: false, message: "이미지 파일을 선택해 주세요." });
    return shrinkCover(file).then(function (prepared) {
    var contentType = imageType(prepared);
    if (!contentType) return Promise.resolve({ ok: false, message: "JPG, PNG, WEBP 이미지만 올릴 수 있습니다." });
    if (!prepared.size || prepared.size > 5 * 1024 * 1024) return Promise.resolve({ ok: false, message: "이미지는 5MB 이하로 올려 주세요." });
    return fetch("/api/courses/" + encodeURIComponent(courseId) + "/cover", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": contentType },
      body: prepared
    }).then(function (response) {
      return response.json().catch(function () {
        return { ok: false, message: "이미지를 저장하지 못했습니다." };
      });
    }).then(function (result) {
      if (!result.ok) return result;
      return refresh(true).then(function () {
        applyLibrary();
        return { ok: true };
      });
    }).catch(function () {
      return { ok: false, message: "이미지를 저장하지 못했습니다." };
    });
    });
  }

  function removeCourseCover(courseId) {
    if (!requireAdmin()) return Promise.resolve({ ok: false, message: "관리자만 이미지를 지울 수 있습니다." });
    return api("/api/courses/" + encodeURIComponent(courseId) + "/cover", { method: "DELETE" }).then(function (result) {
      if (!result.ok) return result;
      return refresh(true).then(function () {
        applyLibrary();
        return { ok: true };
      });
    });
  }

  function addChapter(courseId, title) {
    if (!requireAdmin()) return Promise.resolve({ ok: false, message: "관리자만 챕터를 추가할 수 있습니다." });
    return api("/api/courses/" + encodeURIComponent(courseId) + "/chapters", {
      method: "POST",
      body: { title: title }
    }).then(function (result) {
      if (!result.ok) return result;
      return refresh(true).then(function () {
        applyLibrary();
        placeChapter(courseId, title);
        return { ok: true, index: result.index };
      });
    });
  }

  function moveChapter(courseId, index, direction) {
    if (!requireAdmin()) return Promise.resolve({ ok: false, message: "관리자만 챕터 순서를 바꿀 수 있습니다." });
    return api("/api/courses/" + encodeURIComponent(courseId) + "/chapters/" + encodeURIComponent(index) + "/move", {
      method: "POST",
      body: { direction: direction }
    }).then(function (result) {
      if (!result.ok) return result;
      return refresh(true).then(function () {
        applyLibrary();
        return { ok: true, index: result.index };
      });
    });
  }

  function removeChapter(courseId, index) {
    if (!requireAdmin()) return Promise.resolve({ ok: false, message: "관리자만 챕터를 삭제할 수 있습니다." });
    return api("/api/courses/" + encodeURIComponent(courseId) + "/chapters/" + encodeURIComponent(index), {
      method: "DELETE"
    }).then(function (result) {
      if (!result.ok) return result;
      return refresh(true).then(function () {
        applyLibrary();
        return { ok: true };
      });
    });
  }

  function renameChapter(courseId, index, title) {
    if (!requireAdmin()) return Promise.resolve({ ok: false, message: "관리자만 챕터 이름을 바꿀 수 있습니다." });
    return api("/api/courses/" + encodeURIComponent(courseId) + "/chapters/" + encodeURIComponent(index), {
      method: "PATCH",
      body: { title: title }
    }).then(function (result) {
      if (!result.ok) return result;
      return refresh(true).then(function () {
        applyLibrary();
        return { ok: true };
      });
    });
  }

  function setLessonListed(lessonId, listed) {
    if (!requireAdmin()) return Promise.resolve({ ok: false, message: "관리자만 회차 노출을 바꿀 수 있습니다." });
    return api("/api/lessons/" + encodeURIComponent(lessonId) + "/visibility", {
      method: "POST",
      body: { listed: !!listed }
    }).then(function (result) {
      if (!result.ok) return result;
      return refresh(true).then(function () {
        applyLibrary();
        patchLessonListed(lessonId, listed);
        return { ok: true, listed: !!listed };
      });
    });
  }

  function renameLesson(lessonId, title, numberLabel) {
    if (!requireAdmin()) return Promise.resolve({ ok: false, message: "관리자만 회차 이름을 바꿀 수 있습니다." });
    return api("/api/lessons/" + encodeURIComponent(lessonId), {
      method: "PATCH",
      body: { title: title, numberLabel: numberLabel || "" }
    }).then(function (result) {
      if (!result.ok) return result;
      return refresh(true).then(function () {
        applyLibrary();
        return { ok: true };
      });
    });
  }

  function moveLesson(lessonId, direction) {
    if (!requireAdmin()) return Promise.resolve({ ok: false, message: "관리자만 회차 순서를 바꿀 수 있습니다." });
    return api("/api/lessons/" + encodeURIComponent(lessonId) + "/move", {
      method: "POST",
      body: { direction: direction }
    }).then(function (result) {
      if (!result.ok) return result;
      return refresh(true).then(function () {
        applyLibrary();
        return { ok: true };
      });
    });
  }

  function removeLesson(lessonId) {
    if (!requireAdmin()) return Promise.resolve({ ok: false, message: "관리자만 회차를 삭제할 수 있습니다." });
    return api("/api/lessons/" + encodeURIComponent(lessonId), { method: "DELETE" }).then(function (result) {
      if (!result.ok) return result;
      delete videoCache[lessonId];
      return refresh(true).then(function () {
        applyLibrary();
        return { ok: true };
      });
    });
  }

  applyLibrary();
  var ready = refresh().then(function (data) {
    applyLibrary();
    return data;
  });

  window.VodStore = {
    ready: ready,
    getStudent: getStudent,
    register: register,
    login: login,
    logout: logout,
    clearProgress: clearProgress,
    getProgress: getProgress,
    memberProgressRows: memberProgressRows,
    memberCourseProgress: memberCourseProgress,
    courseState: courseState,
    savePosition: savePosition,
    markComplete: markComplete,
    resumePoint: resumePoint,
    resumeCourse: resumeCourse,
    summary: summary,
    enrollmentStatus: enrollmentStatus,
    enrollmentFor: enrollmentFor,
    accessState: accessState,
    canWatch: canWatch,
    applyCourse: applyCourse,
    listEnrollments: listEnrollments,
    setEnrollment: setEnrollment,
    grantEnrollment: grantEnrollment,
    setUserRole: setUserRole,
    deleteUser: deleteUser,
    listUsers: listUsers,
    videoMeta: videoMeta,
    isCustomLesson: isCustomLesson,
    getVideoUrl: getVideoUrl,
    saveVideo: saveVideo,
    removeVideo: removeVideo,
    addLesson: addLesson,
    addChapter: addChapter,
    moveChapter: moveChapter,
    removeChapter: removeChapter,
    renameChapter: renameChapter,
    setLessonListed: setLessonListed,
    renameLesson: renameLesson,
    moveLesson: moveLesson,
    removeLesson: removeLesson,
    saveCoursePage: saveCoursePage,
    createCourse: createCourse,
    deleteCourse: deleteCourse,
    saveCourseCover: saveCourseCover,
    removeCourseCover: removeCourseCover
  };
})();
