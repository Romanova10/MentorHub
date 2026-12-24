const main = document.querySelector("#main"),
  nav = document.querySelector("#navlinks"),
  dialog = document.querySelector("#dialog");
let user = null,
  mentors = [],
  page = "home",
  selectedSlot = null;
const esc = (v) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (x) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[
        x
      ])
  );
const initials = (name) =>
  name
    .split(" ")
    .map((x) => x[0])
    .slice(0, 2)
    .join("");
const avatar = (m) =>
  '<span class="avatar av' +
  (m.id % 6) +
  '">' +
  esc(initials(m.name)) +
  "</span>";
const datefmt = (d) =>
  new Date(d + "T00:00:00").toLocaleDateString("ru-RU", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
const roleNames = {
  student: "Студент",
  mentor: "Наставник",
  admin: "Администратор",
};
const statusNames = {
  pending: "На рассмотрении",
  confirmed: "Подтверждена",
  rejected: "Отклонена",
  cancelled: "Отменена",
};
async function api(url, data) {
  const res = await fetch(
    "/api/" + url,
    data === undefined
      ? {}
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
        }
  );
  const result = await res.json();
  if (!res.ok) throw Error(result.error || "Ошибка сервера");
  return result;
}
let timer;
function toast(message, error = false) {
  const t = document.querySelector("#toast");
  t.textContent = message;
  t.className = "toast show" + (error ? " error" : "");
  clearTimeout(timer);
  timer = setTimeout(() => (t.className = "toast"), 3600);
}
async function safe(fn) {
  try {
    await fn();
  } catch (e) {
    toast(e.message, true);
  }
}
function navigate(p) {
  if (dialog.open) dialog.close();
  page = p;
  render();
  window.scrollTo(0, 0);
}
function navbar() {
  nav.innerHTML =
    '<button class="textlink" data-page="home">Наставники</button>' +
    (user
      ? '<button class="textlink" data-page="dashboard">Личный кабинет</button><button class="outline" id="logout">Выйти</button>'
      : '<button class="textlink" data-page="login">Войти</button><button data-page="register">Регистрация</button>');
}
async function render() {
  navbar();
  await safe(async () => {
    if (page === "home") await home();
    else if (page === "dashboard" && user) await dashboard();
    else auth(page === "register");
  });
}
async function home() {
  mentors = await api("mentors");
  main.innerHTML =
    '<section class="hero"><div class="wrap"><div><span class="eyebrow">Профессиональное развитие</span><h1>Найди своего<br>наставника</h1><p>Учись у опытных специалистов, получай ответы на вопросы и двигайся к своим профессиональным целям.</p><button class="btn" id="explore">Найти наставника →</button></div><div class="hero-art"><div class="art-card"><span class="avatar av2">АС</span><div><h3>Личная консультация</h3><p>Опыт, который помогает расти</p></div></div><div class="art-card"><span class="avatar av5">✓</span><div><h3>Удобное расписание</h3><p>Выбери своё время</p></div></div></div></div></section><section class="wrap catalog" id="catalog"><div class="section-title"><div><h2>Наши наставники</h2><p>Найдите специалиста по интересующему направлению</p></div><span class="muted" id="count"></span></div><div class="filters"><input type="search" id="query" placeholder="Поиск по имени или специализации" aria-label="Поиск"><select id="specialty" aria-label="Фильтр"><option value="">Все направления</option>' +
    [...new Set(mentors.map((m) => m.specialty))]
      .sort()
      .map((s) => "<option>" + esc(s) + "</option>")
      .join("") +
    '</select></div><div class="grid" id="cards"></div></section>';
  document.querySelector("#query").oninput = filter;
  document.querySelector("#specialty").onchange = filter;
  document.querySelector("#explore").onclick = () =>
    document.querySelector("#catalog").scrollIntoView({ behavior: "smooth" });
  filter();
}
function filter() {
  let q = document.querySelector("#query").value.toLowerCase(),
    s = document.querySelector("#specialty").value;
  let matches = mentors.filter(
    (m) =>
      (m.name + " " + m.specialty + " " + m.bio).toLowerCase().includes(q) &&
      (!s || m.specialty === s)
  );
  document.querySelector("#count").textContent = "Найдено: " + matches.length;
  document.querySelector("#cards").innerHTML =
    matches
      .map(
        (m) =>
          '<article class="card"><div class="card-top">' +
          avatar(m) +
          "<div><h3>" +
          esc(m.name) +
          "</h3><p>" +
          esc(m.experience || "Наставник") +
          '</p></div></div><span class="tag">' +
          esc(m.specialty) +
          "</span><p>" +
          esc(m.bio) +
          '</p><button class="outline" data-mentor="' +
          m.id +
          '">Профиль и запись →</button></article>'
      )
      .join("") || '<div class="empty">Наставники не найдены.</div>';
}
async function profile(id) {
  const m = mentors.find((m) => m.id === id);
  if (!m) return;
  const slots = await api("slots?mentor=" + id);
  selectedSlot = null;
  dialog.innerHTML =
    '<button class="close" id="close" aria-label="Закрыть">✕</button><div class="card-top">' +
    avatar(m) +
    "<div><h2>" +
    esc(m.name) +
    '</h2><span class="tag">' +
    esc(m.specialty) +
    '</span></div></div><p class="detail-bio">' +
    esc(m.bio) +
    "</p><p>" +
    esc(m.experience) +
    '</p><h3>Доступное время</h3><p>Выберите удобную дату и время консультации.</p><div class="slots">' +
    (slots
      .map(
        (s) =>
          '<button class="slot" data-slot="' +
          s.id +
          '">' +
          datefmt(s.date) +
          " · " +
          esc(s.time) +
          "</button>"
      )
      .join("") || '<span class="muted">Свободного времени пока нет.</span>') +
    "</div>" +
    (user?.role === "student" && slots.length
      ? '<form class="form" id="book-form"><label>Тема консультации<textarea name="topic" required maxlength="500" placeholder="Расскажите, что хотите обсудить"></textarea></label><button>Записаться на консультацию</button></form>'
      : !user
      ? '<p>Для записи на консультацию войдите в аккаунт.</p><button data-page="login">Войти</button>'
      : "");
  dialog.showModal();
  document.querySelector("#book-form")?.addEventListener("submit", (e) => {
    e.preventDefault();
    safe(async () => {
      if (!selectedSlot) throw Error("Выберите время консультации");
      await api("book", {
        slot: selectedSlot,
        topic: new FormData(e.target).get("topic"),
      });
      dialog.close();
      toast("Заявка на консультацию отправлена");
      navigate("dashboard");
    });
  });
}
function auth(register) {
  main.innerHTML =
    '<section class="auth"><h2>' +
    (register ? "Создать аккаунт" : "Войти в MentorHub") +
    "</h2><p>" +
    (register
      ? "Присоединяйтесь к сообществу наставников."
      : "Войдите, чтобы управлять консультациями.") +
    '</p><form class="form" id="auth-form">' +
    (register
      ? '<label>Имя и фамилия<input name="name" required maxlength="100" placeholder="Иван Иванов"></label><label>Роль<select name="role"><option value="student">Студент</option><option value="mentor">Наставник</option></select></label>'
      : "") +
    '<label>Email<input name="email" type="email" required placeholder="example@mail.ru"></label><label>Пароль<input name="password" type="password" required minlength="6" placeholder="Минимум 6 символов"></label><button class="btn">' +
    (register ? "Зарегистрироваться" : "Войти") +
    "</button></form><p>" +
    (register
      ? 'Уже есть аккаунт? <button class="textlink" data-page="login">Войти</button>'
      : 'Нет аккаунта? <button class="textlink" data-page="register">Регистрация</button>') +
    "</p>" +
    (register
      ? ""
      : '<div class="demo"><strong>Демонстрационные аккаунты</strong><br>Пароль demo123<br><button class="outline" data-demo="student@demo.ru">Студент</button><button class="outline" data-demo="anna@demo.ru">Наставник</button></div>') +
    "</section>";
  document.querySelector("#auth-form").onsubmit = (e) => {
    e.preventDefault();
    login(
      register ? "register" : "login",
      Object.fromEntries(new FormData(e.target))
    );
  };
}
async function login(type, data) {
  await safe(async () => {
    await api(type, data);
    user = (await api("me")).user;
    toast("Вы вошли в аккаунт");
    navigate(user.role === "student" ? "home" : "dashboard");
  });
}
function action(b, status, label, cls = "outline") {
  return (
    '<button class="' +
    cls +
    '" data-status="' +
    status +
    '" data-id="' +
    b.id +
    '">' +
    label +
    "</button>"
  );
}
function booking(b) {
  const pending = b.status === "pending",
    active = pending || b.status === "confirmed";
  let actions = "";
  if (user.role === "mentor" && pending)
    actions =
      action(b, "confirmed", "Подтвердить", "") +
      action(b, "rejected", "Отклонить", "danger");
  if (["student", "admin"].includes(user.role) && active)
    actions = action(b, "cancelled", "Отменить", "danger");
  return (
    '<div class="booking"><div><strong>' +
    esc(
      user.role === "student"
        ? b.mentor
        : user.role === "mentor"
        ? b.student
        : b.student + " → " + b.mentor
    ) +
    "</strong><p>" +
    esc(b.topic) +
    "</p></div><div><strong>" +
    datefmt(b.date) +
    " · " +
    esc(b.time) +
    '</strong><br><span class="status ' +
    b.status +
    '">' +
    statusNames[b.status] +
    '</span></div><div class="actions">' +
    actions +
    "</div></div>"
  );
}
async function dashboard() {
  const d = await api("dashboard");
  main.innerHTML =
    '<section class="wrap dashboard"><span class="eyebrow">' +
    roleNames[user.role] +
    "</span><h2>Личный кабинет</h2><p>Здравствуйте, " +
    esc(user.name) +
    '!</p><div class="panel"><h3>' +
    (user.role === "student" ? "Мои консультации" : "Заявки на консультации") +
    "</h3>" +
    (d.bookings.map(booking).join("") ||
      '<div class="empty">Пока нет записей на консультации.</div>') +
    "</div>" +
    (user.role === "student"
      ? '<button data-page="home">Найти наставника</button>'
      : "") +
    (user.role === "mentor" ? mentorPanel(d) : "") +
    (user.role === "admin" ? adminPanel(d) : "") +
    "</section>";
  document.querySelector("#profile-form")?.addEventListener("submit", (e) => {
    e.preventDefault();
    mutate(
      "profile",
      Object.fromEntries(new FormData(e.target)),
      "Профиль сохранён"
    );
  });
  document.querySelector("#slot-form")?.addEventListener("submit", (e) => {
    e.preventDefault();
    mutate(
      "add-slot",
      Object.fromEntries(new FormData(e.target)),
      "Время добавлено"
    );
  });
}
function mentorPanel(d) {
  const m = d.profile;
  return (
    '<div class="panel"><h3>Расписание</h3><form class="row" id="slot-form"><input type="date" name="date" required aria-label="Дата"><input type="time" name="time" required aria-label="Время"><button>Добавить время</button></form><div class="slots" style="margin-top:20px">' +
    (d.slots
      .map(
        (s) =>
          '<div class="slot ' +
          (s.busy ? "busy" : "") +
          '" style="border-radius:9px;padding:8px 10px">' +
          datefmt(s.date) +
          " · " +
          esc(s.time) +
          (s.busy
            ? " · Занято"
            : ' <button class="textlink" data-remove-slot="' +
              s.id +
              '" aria-label="Удалить время">×</button>') +
          "</div>"
      )
      .join("") || '<span class="muted">Добавьте свободное время.</span>') +
    '</div></div><div class="panel"><h3>Редактирование профиля</h3><form class="form" id="profile-form"><label>Имя<input name="name" required value="' +
    esc(user.name) +
    '"></label><label>Специализация<input name="specialty" required value="' +
    esc(m.specialty) +
    '"></label><label>Опыт<input name="experience" value="' +
    esc(m.experience) +
    '"></label><label>О себе<textarea name="bio" required rows="4">' +
    esc(m.bio) +
    '</textarea></label><button class="btn">Сохранить профиль</button></form></div>'
  );
}
function adminPanel(d) {
  return (
    '<div class="panel"><h3>Пользователи (' +
    d.users.length +
    ")</h3>" +
    d.users
      .map(
        (u) =>
          '<div class="booking"><div><strong>' +
          esc(u.name) +
          "</strong><p>" +
          esc(u.email) +
          "</p></div><span>" +
          roleNames[u.role] +
          "</span><div>" +
          (u.role !== "admin"
            ? '<button class="danger" data-remove-user="' +
              u.id +
              '">Удалить</button>'
            : "") +
          "</div></div>"
      )
      .join("") +
    "</div>"
  );
}
async function mutate(url, data, message) {
  await safe(async () => {
    await api(url, data);
    user = (await api("me")).user;
    toast(message);
    await render();
  });
}
document.addEventListener("click", (e) => {
  const el = e.target.closest("button,a");
  if (!el) return;
  const d = el.dataset;
  if (d.page) {
    e.preventDefault();
    navigate(d.page);
  } else if (el.id === "logout") {
    safe(async () => {
      await api("logout", {});
      user = null;
      navigate("home");
    });
  } else if (d.mentor) {
    safe(() => profile(+d.mentor));
  } else if (el.id === "close") {
    dialog.close();
  } else if (d.slot) {
    selectedSlot = +d.slot;
    dialog
      .querySelectorAll(".slot")
      .forEach((x) => x.classList.toggle("selected", x === el));
  } else if (d.demo) {
    login("login", { email: d.demo, password: "demo123" });
  } else if (d.status) {
    mutate("status", { id: +d.id, status: d.status }, "Статус записи обновлён");
  } else if (d.removeSlot) {
    mutate("delete-slot", { id: +d.removeSlot }, "Время удалено");
  } else if (d.removeUser && confirm("Удалить пользователя и его записи?")) {
    mutate("delete-user", { id: +d.removeUser }, "Пользователь удалён");
  }
});
safe(async () => {
  user = (await api("me")).user;
  await render();
});
