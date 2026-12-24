import sqlite3, secrets, hashlib, hmac, datetime, html, json
from pathlib import Path
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs

ROOT = Path(__file__).parent
DB = ROOT / 'mentorhub.db'
def db():
    conn = sqlite3.connect(DB, timeout=10)
    conn.row_factory = sqlite3.Row
    conn.execute('PRAGMA foreign_keys=ON')
    return conn

def password(raw, salt=None):
    salt = salt or secrets.token_hex(16)
    return salt + '$' + hashlib.pbkdf2_hmac('sha256', raw.encode(), bytes.fromhex(salt), 200000).hex()

def init():
    with db() as c:
        c.executescript("""
        CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT UNIQUE NOT NULL, password TEXT NOT NULL, role TEXT CHECK(role IN ('student','mentor','admin')) NOT NULL);
        CREATE TABLE IF NOT EXISTS mentors(user_id INTEGER PRIMARY KEY REFERENCES users ON DELETE CASCADE, specialty TEXT NOT NULL, bio TEXT NOT NULL, experience TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS slots(id INTEGER PRIMARY KEY, mentor_id INTEGER NOT NULL REFERENCES mentors ON DELETE CASCADE, date TEXT NOT NULL, time TEXT NOT NULL, UNIQUE(mentor_id,date,time));
        CREATE TABLE IF NOT EXISTS bookings(id INTEGER PRIMARY KEY, slot_id INTEGER NOT NULL REFERENCES slots ON DELETE CASCADE, student_id INTEGER NOT NULL REFERENCES users ON DELETE CASCADE, topic TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','confirmed','rejected','cancelled')));
        CREATE UNIQUE INDEX IF NOT EXISTS unique_active_slot ON bookings(slot_id) WHERE status IN ('pending','confirmed');
        CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, user_id INTEGER REFERENCES users ON DELETE CASCADE);
        """)
        if not c.execute('SELECT 1 FROM users LIMIT 1').fetchone():
            people = [
                ('Анна Смирнова','anna@demo.ru','mentor','UX/UI дизайн','Помогу собрать портфолио, освоить Figma и подготовиться к собеседованию.','6 лет опыта'),
                ('Дмитрий Волков','dmitry@demo.ru','mentor','Веб-разработка','Разбираем Python, JavaScript и первые проекты. Помогу построить план обучения.','8 лет опыта'),
                ('Мария Кузнецова','maria@demo.ru','mentor','Аналитика данных','Консультации по SQL, аналитике и карьерному развитию.','5 лет опыта'),
                ('Алексей Орлов','alex@demo.ru','mentor','Управление проектами','Помогу с планированием, коммуникацией в команде и управлением продуктом.','7 лет опыта'),
                ('Елена Морозова','elena@demo.ru','mentor','Карьерное развитие','Подготовим резюме, определим цели и стратегию поиска работы.','9 лет опыта'),
                ('Иван Петров','ivan@demo.ru','mentor','Веб-разработка','Помогу освоить backend, базы данных и разработать учебный проект.','4 года опыта'),
                ('Студент','student@demo.ru','student','','','')]
            for name,email,role,spec,bio,exp in people:
                uid=c.execute('INSERT INTO users(name,email,password,role) VALUES(?,?,?,?)',(name,email,password('demo123'),role)).lastrowid
                if role=='mentor':
                    c.execute('INSERT INTO mentors VALUES(?,?,?,?)',(uid,spec,bio,exp))
                    for days in (1,3,5):
                        for time in ('10:00','14:00','16:00'):
                            date=(datetime.date.today()+datetime.timedelta(days=days)).isoformat()
                            c.execute('INSERT INTO slots(mentor_id,date,time) VALUES(?,?,?)',(uid,date,time))

def rows(c,sql,args=()):
    return [dict(r) for r in c.execute(sql,args).fetchall()]
def require(condition, message='Недостаточно прав'):
    if not condition: raise ValueError(message)
def future(date,time):
    return datetime.datetime.fromisoformat(date+'T'+time)>datetime.datetime.now()
def clean(value, maxlen=500):
    return str(value or '').strip()[:maxlen]

class Handler(BaseHTTPRequestHandler):
    def send_json(self, data, status=200, cookie=None):
        body=json.dumps(data,ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header('Content-Type','application/json; charset=utf-8')
        self.send_header('Content-Length',str(len(body)))
        self.send_header('Cache-Control','no-store')
        if cookie: self.send_header('Set-Cookie',cookie)
        self.end_headers(); self.wfile.write(body)
    def do_GET(self):
        path=urlparse(self.path).path
        if path in ('/','/style.css','/app.js'):
            name={'/':'index.html','/style.css':'style.css','/app.js':'app.js'}[path]
            content=(ROOT/name).read_bytes()
            self.send_response(200)
            self.send_header('Content-Type',{'index.html':'text/html','style.css':'text/css','app.js':'text/javascript'}[name]+'; charset=utf-8')
            self.send_header('Content-Length',str(len(content))); self.end_headers(); self.wfile.write(content)
        elif path.startswith('/api/'): self.api(path,{})
        else: self.send_error(404)
    def do_POST(self):
        try:
            length=int(self.headers.get('Content-Length','0'))
            require(0<length<20000,'Неверный запрос')
            payload=json.loads(self.rfile.read(length))
            require(isinstance(payload,dict),'Неверный запрос')
            self.api(urlparse(self.path).path,payload)
        except (ValueError,TypeError): self.send_json({'error':'Неверный запрос'},400)
    def api(self,path,p):
        try:
            with db() as c:
                token=next((x.strip()[8:] for x in self.headers.get('Cookie','').split(';') if x.strip().startswith('session=')),'')
                u=c.execute('SELECT users.id,name,email,role FROM sessions JOIN users ON users.id=sessions.user_id WHERE token=?',(token,)).fetchone()
                user=dict(u) if u else None
                role=user['role'] if user else ''
                uid=user['id'] if user else None
                if self.command=='GET':
                    if path=='/api/me': data={'user':user}
                    elif path=='/api/mentors':
                        data=rows(c,'SELECT users.id,name,specialty,bio,experience FROM mentors JOIN users ON users.id=mentors.user_id ORDER BY users.id')
                    elif path=='/api/slots':
                        mid=int(parse_qs(urlparse(self.path).query).get('mentor',[0])[0])
                        data=[s for s in rows(c,"SELECT id,date,time FROM slots WHERE mentor_id=? AND NOT EXISTS(SELECT 1 FROM bookings WHERE slot_id=slots.id AND status IN ('pending','confirmed')) ORDER BY date,time",(mid,)) if future(s['date'],s['time'])]
                    elif path=='/api/dashboard':
                        require(user)
                        sql='''SELECT bookings.id,bookings.status,topic,date,time,student.name AS student,mentor.name AS mentor FROM bookings JOIN slots ON slots.id=bookings.slot_id JOIN users student ON student.id=student_id JOIN users mentor ON mentor.id=mentor_id'''
                        where={'student':(' WHERE student_id=?',(uid,)), 'mentor':(' WHERE mentor_id=?',(uid,)), 'admin':('',())}[role]
                        data={'bookings':rows(c,sql+where[0]+' ORDER BY date,time',where[1])}
                        if role=='mentor':
                            data['profile']=dict(c.execute('SELECT * FROM mentors WHERE user_id=?',(uid,)).fetchone())
                            data['slots']=rows(c,"SELECT slots.*, EXISTS(SELECT 1 FROM bookings WHERE slot_id=slots.id AND status IN ('pending','confirmed')) AS busy FROM slots WHERE mentor_id=? ORDER BY date,time",(uid,))
                        if role=='admin': data['users']=rows(c,'SELECT id,name,email,role FROM users ORDER BY id')
                    else: return self.send_json({'error':'Страница не найдена'},404)
                    return self.send_json(data)
                if path in ('/api/login','/api/register'):
                    email=clean(p.get('email'),150).lower(); raw=str(p.get('password',''))
                    if path=='/api/register':
                        name=clean(p.get('name'),100); newrole=p.get('role','student')
                        require(name and '@' in email and 6<=len(raw)<=128,'Введите имя, email и пароль от 6 символов')
                        require(newrole in ('student','mentor'))
                        uid=c.execute('INSERT INTO users(name,email,password,role) VALUES(?,?,?,?)',(name,email,password(raw),newrole)).lastrowid
                        if newrole=='mentor':
                            c.execute('INSERT INTO mentors VALUES(?,?,?,?)',(uid,'Другое','Расскажите о себе в личном кабинете.',''))
                    else:
                        account=c.execute('SELECT * FROM users WHERE email=?',(email,)).fetchone()
                        require(account and hmac.compare_digest(account['password'],password(raw,account['password'].split('$')[0])),'Неверный email или пароль')
                        uid=account['id']
                    session=secrets.token_urlsafe(32)
                    c.execute('DELETE FROM sessions WHERE token=?',(token,))
                    c.execute('INSERT INTO sessions VALUES(?,?)',(session,uid)); c.commit()
                    return self.send_json({'ok':True},cookie='session='+session+'; HttpOnly; SameSite=Lax; Path=/')
                if path=='/api/logout':
                    c.execute('DELETE FROM sessions WHERE token=?',(token,)); c.commit()
                    return self.send_json({'ok':True},cookie='session=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax')
                require(user,'Войдите в аккаунт')
                if path=='/api/book':
                    require(role=='student','Запись доступна студентам')
                    sid=int(p.get('slot',0)); topic=clean(p.get('topic'))
                    slot=c.execute('SELECT * FROM slots WHERE id=?',(sid,)).fetchone()
                    require(slot and future(slot['date'],slot['time']) and topic,'Выберите время и укажите тему')
                    c.execute('INSERT INTO bookings(slot_id,student_id,topic) VALUES(?,?,?)',(sid,uid,topic))
                elif path=='/api/status':
                    bid=int(p.get('id',0)); status=p.get('status')
                    c.execute('BEGIN IMMEDIATE')
                    b=c.execute('SELECT bookings.*,mentor_id FROM bookings JOIN slots ON slots.id=slot_id WHERE bookings.id=?',(bid,)).fetchone()
                    require(b,'Запись не найдена')
                    allowed=(role=='student' and b['student_id']==uid and status=='cancelled' and b['status'] in ('pending','confirmed')) or (role=='mentor' and b['mentor_id']==uid and status in ('confirmed','rejected') and b['status']=='pending') or (role=='admin' and status=='cancelled' and b['status'] in ('pending','confirmed'))
                    require(allowed,'Это действие недоступно')
                    c.execute('UPDATE bookings SET status=? WHERE id=?',(status,bid))
                elif path=='/api/profile':
                    require(role=='mentor')
                    name=clean(p.get('name'),100); spec=clean(p.get('specialty'),100); bio=clean(p.get('bio')); exp=clean(p.get('experience'),100)
                    require(name and spec and bio,'Заполните обязательные поля')
                    c.execute('UPDATE users SET name=? WHERE id=?',(name,uid))
                    c.execute('UPDATE mentors SET specialty=?,bio=?,experience=? WHERE user_id=?',(spec,bio,exp,uid))
                elif path=='/api/add-slot':
                    require(role=='mentor')
                    date=clean(p.get('date')); time=clean(p.get('time'))
                    require(future(date,time),'Выберите будущую дату и время')
                    c.execute('INSERT INTO slots(mentor_id,date,time) VALUES(?,?,?)',(uid,date,time))
                elif path=='/api/delete-slot':
                    require(role=='mentor')
                    c.execute("DELETE FROM slots WHERE id=? AND mentor_id=? AND NOT EXISTS(SELECT 1 FROM bookings WHERE slot_id=slots.id)",(int(p.get('id',0)),uid))
                    require(c.total_changes,'Нельзя удалить время с историей записей')
                elif path=='/api/delete-user':
                    require(role=='admin' and int(p.get('id',0))!=uid)
                    c.execute("DELETE FROM users WHERE id=? AND role!='admin'",(int(p.get('id',0)),))
                    require(c.total_changes,'Пользователь не найден')
                else: return self.send_json({'error':'Страница не найдена'},404)
                c.commit(); return self.send_json({'ok':True})
        except sqlite3.IntegrityError:
            self.send_json({'error':'Email уже зарегистрирован или выбранное время уже занято'},409)
        except (ValueError,TypeError,KeyError) as e:
            self.send_json({'error':str(e) or 'Проверьте данные'},400)

if __name__=='__main__':
    init()
    import argparse
    import threading
    import webbrowser
    parser = argparse.ArgumentParser()
    import os

    parser.add_argument(
        '--port',
        type=int,
        default=int(os.environ.get('PORT', 8765))
    )
    parser.add_argument('--open', action='store_true')
    args = parser.parse_args()

    with ThreadingHTTPServer(('0.0.0.0', args.port), Handler) as httpd:
        url = f'http://127.0.0.1:{httpd.server_port}/'
        print(f'MentorHub: {url}', flush=True)
        if args.open:
            threading.Timer(0.5, webbrowser.open, args=(url,)).start()
        httpd.serve_forever()

