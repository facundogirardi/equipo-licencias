package api

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"errors"
	"fmt"
	"log/slog"
	"net"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	"golang.org/x/crypto/argon2"

	"equipo-licencias/internal/model"
	"equipo-licencias/internal/store"
)

const (
	sessionCookie = "session"
	sessionTTL    = 12 * time.Hour
	rememberTTL   = 30 * 24 * time.Hour // con "recordarme en este dispositivo"
	// csrfHeader lo manda el front en toda petición que modifica datos. Un formulario
	// de otro sitio no puede agregar encabezados propios, así que no pasa este control.
	csrfHeader = "X-Requested-With"
	csrfValue  = "equipo-licencias"
)

// Auth maneja usuarios con contraseña y sesiones en una cookie firmada con HMAC.
// La cookie lleva el usuario, la versión de sesión y el vencimiento: al cambiar la
// clave o deshabilitar al usuario se incrementa la versión y se invalidan sus sesiones.
type Auth struct {
	key     []byte
	limiter *loginLimiter
}

// NewAuth recibe el secreto del que se deriva la clave de firma de las sesiones.
func NewAuth(secret string) *Auth {
	k := sha256.Sum256([]byte("equipo-licencias/session/v2/" + secret))
	return &Auth{key: k[:], limiter: newLoginLimiter()}
}

// ---------- contraseñas (argon2id, parámetros recomendados por OWASP) ----------

const (
	argonTime    = 2
	argonMemory  = 19 * 1024
	argonThreads = 1
	argonKeyLen  = 32
)

func hashPassword(pw string) string {
	salt := make([]byte, 16)
	_, _ = rand.Read(salt)
	h := argon2.IDKey([]byte(pw), salt, argonTime, argonMemory, argonThreads, argonKeyLen)
	return fmt.Sprintf("$argon2id$v=19$m=%d,t=%d,p=%d$%s$%s", argonMemory, argonTime, argonThreads,
		base64.RawStdEncoding.EncodeToString(salt), base64.RawStdEncoding.EncodeToString(h))
}

func checkPassword(encoded, pw string) bool {
	parts := strings.Split(encoded, "$")
	if len(parts) != 6 || parts[1] != "argon2id" {
		return false
	}
	var m, t uint32
	var p uint8
	if _, err := fmt.Sscanf(parts[3], "m=%d,t=%d,p=%d", &m, &t, &p); err != nil {
		return false
	}
	salt, err1 := base64.RawStdEncoding.DecodeString(parts[4])
	want, err2 := base64.RawStdEncoding.DecodeString(parts[5])
	if err1 != nil || err2 != nil {
		return false
	}
	got := argon2.IDKey([]byte(pw), salt, t, m, p, uint32(len(want)))
	return subtle.ConstantTimeCompare(got, want) == 1
}

// dummyHash se usa cuando el usuario no existe, para que el login tarde lo mismo
// y no se pueda averiguar qué usuarios existen midiendo el tiempo de respuesta.
var dummyHash = hashPassword("usuario-inexistente")

func validatePassword(username, pw string) error {
	switch {
	case len([]rune(pw)) < 10:
		return errors.New("la contraseña debe tener al menos 10 caracteres")
	case len(pw) > 128:
		return errors.New("la contraseña es demasiado larga")
	case strings.EqualFold(pw, username):
		return errors.New("la contraseña no puede ser igual al usuario")
	}
	return nil
}

func validUsername(u string) bool {
	if len(u) < 2 || len(u) > 40 {
		return false
	}
	for _, c := range u {
		if !(c >= 'a' && c <= 'z' || c >= '0' && c <= '9' || c == '.' || c == '_' || c == '-') {
			return false
		}
	}
	return true
}

// ---------- sesiones ----------

func (a *Auth) mac(username string, ver int, exp int64) string {
	m := hmac.New(sha256.New, a.key)
	fmt.Fprintf(m, "%s|%d|%d", username, ver, exp)
	return base64.RawURLEncoding.EncodeToString(m.Sum(nil))
}

func (a *Auth) cookieValue(u model.User, exp time.Time) string {
	user := base64.RawURLEncoding.EncodeToString([]byte(u.Username))
	return fmt.Sprintf("%s.%d.%d.%s", user, u.SessionVersion, exp.Unix(), a.mac(u.Username, u.SessionVersion, exp.Unix()))
}

// parseCookie valida la firma y el vencimiento. La versión se compara después con la del usuario.
func (a *Auth) parseCookie(v string) (username string, ver int, ok bool) {
	parts := strings.Split(v, ".")
	if len(parts) != 4 {
		return "", 0, false
	}
	b, err := base64.RawURLEncoding.DecodeString(parts[0])
	if err != nil {
		return "", 0, false
	}
	ver, err1 := strconv.Atoi(parts[1])
	exp, err2 := strconv.ParseInt(parts[2], 10, 64)
	if err1 != nil || err2 != nil || time.Now().Unix() > exp {
		return "", 0, false
	}
	if !hmac.Equal([]byte(parts[3]), []byte(a.mac(string(b), ver, exp))) {
		return "", 0, false
	}
	return string(b), ver, true
}

func isHTTPS(r *http.Request) bool {
	return r.TLS != nil || r.Header.Get("X-Forwarded-Proto") == "https"
}

func (s *Server) setSession(w http.ResponseWriter, r *http.Request, u model.User, ttl time.Duration) {
	exp := time.Now().Add(ttl)
	http.SetCookie(w, &http.Cookie{
		Name: sessionCookie, Value: s.Auth.cookieValue(u, exp), Path: "/", Expires: exp,
		HttpOnly: true, Secure: isHTTPS(r), SameSite: http.SameSiteStrictMode,
	})
}

func clearSession(w http.ResponseWriter, r *http.Request) {
	http.SetCookie(w, &http.Cookie{
		Name: sessionCookie, Value: "", Path: "/", MaxAge: -1,
		HttpOnly: true, Secure: isHTTPS(r), SameSite: http.SameSiteStrictMode,
	})
}

// currentUser devuelve el usuario de la sesión, o false si no hay una sesión válida.
func (s *Server) currentUser(r *http.Request) (model.User, bool) {
	c, err := r.Cookie(sessionCookie)
	if err != nil {
		return model.User{}, false
	}
	name, ver, ok := s.Auth.parseCookie(c.Value)
	if !ok {
		return model.User{}, false
	}
	u, err := s.Store.GetUser(r.Context(), name)
	if err != nil || u.Disabled || u.SessionVersion != ver {
		return model.User{}, false
	}
	return u, true
}

type ctxKey struct{}

func userFrom(ctx context.Context) (model.User, bool) {
	u, ok := ctx.Value(ctxKey{}).(model.User)
	return u, ok
}

// publicAPI son las rutas de /api que no requieren sesión.
var publicAPI = map[string]bool{
	"/api/me":          true,
	"/api/auth/login":  true,
	"/api/auth/logout": true,
}

// mustChangeAllowed son las rutas que puede usar alguien con contraseña temporal.
var mustChangeAllowed = map[string]bool{
	"/api/me":            true,
	"/api/auth/logout":   true,
	"/api/auth/password": true,
}

// protect exige sesión en toda la API (salvo login, logout y me), el encabezado
// anti-CSRF en los métodos que modifican, y el cambio de la contraseña temporal.
func (s *Server) protect(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !strings.HasPrefix(r.URL.Path, "/api/") {
			next.ServeHTTP(w, r)
			return
		}
		if r.Method != http.MethodGet && r.Method != http.MethodHead && r.Header.Get(csrfHeader) != csrfValue {
			writeErr(w, http.StatusForbidden, "falta el encabezado "+csrfHeader)
			return
		}
		if publicAPI[r.URL.Path] {
			next.ServeHTTP(w, r)
			return
		}
		u, ok := s.currentUser(r)
		if !ok {
			writeErr(w, http.StatusUnauthorized, "tenés que iniciar sesión")
			return
		}
		if u.MustChange && !mustChangeAllowed[r.URL.Path] {
			writeErr(w, http.StatusForbidden, "tenés que cambiar la contraseña temporal")
			return
		}
		next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), ctxKey{}, u)))
	})
}

// adminOnly protege un handler: solo pasa un usuario con rol administrador.
func (s *Server) adminOnly(h http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if u, ok := userFrom(r.Context()); !ok || u.Role != model.RoleAdmin {
			writeErr(w, http.StatusForbidden, "solo un administrador puede hacer este cambio")
			return
		}
		h(w, r)
	}
}

// ---------- límite de intentos de login ----------

const (
	maxFailsPerUser = 5
	maxFailsPerIP   = 20
	failWindow      = 15 * time.Minute
)

type loginLimiter struct {
	mu    sync.Mutex
	fails map[string][]time.Time
}

func newLoginLimiter() *loginLimiter { return &loginLimiter{fails: map[string][]time.Time{}} }

func (l *loginLimiter) recent(key string, now time.Time) []time.Time {
	ts := l.fails[key]
	i := 0
	for i < len(ts) && now.Sub(ts[i]) > failWindow {
		i++
	}
	ts = ts[i:]
	if len(ts) == 0 {
		delete(l.fails, key)
	} else {
		l.fails[key] = ts
	}
	return ts
}

func (l *loginLimiter) blocked(user, ip string) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := time.Now()
	return len(l.recent("u:"+user, now)) >= maxFailsPerUser || len(l.recent("ip:"+ip, now)) >= maxFailsPerIP
}

func (l *loginLimiter) fail(user, ip string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := time.Now()
	l.fails["u:"+user] = append(l.recent("u:"+user, now), now)
	l.fails["ip:"+ip] = append(l.recent("ip:"+ip, now), now)
}

func (l *loginLimiter) reset(user string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	delete(l.fails, "u:"+user)
}

// clientIP: en Cloud Run el balanceador agrega la IP real al final de X-Forwarded-For.
func clientIP(r *http.Request) string {
	if xff := r.Header.Get("X-Forwarded-For"); xff != "" {
		parts := strings.Split(xff, ",")
		return strings.TrimSpace(parts[len(parts)-1])
	}
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	return host
}

// ---------- handlers de sesión ----------

type userView struct {
	Username   string    `json:"username"`
	Name       string    `json:"name"`
	Role       string    `json:"role"`
	PersonID   string    `json:"personId"`
	MustChange bool      `json:"mustChange"`
	Disabled   bool      `json:"disabled"`
	CreatedAt  time.Time `json:"createdAt"`
	LastLogin  time.Time `json:"lastLogin"`
}

func view(u model.User) userView {
	return userView{u.Username, u.Name, u.Role, u.PersonID, u.MustChange, u.Disabled, u.CreatedAt, u.LastLogin}
}

func (s *Server) demoAllowed(ctx context.Context) bool {
	if !s.Demo {
		return false
	}
	st, err := s.Store.GetSettings(ctx)
	if err != nil {
		return false
	}
	return st.AllowDemoLogin
}

func (s *Server) me(w http.ResponseWriter, r *http.Request) {
	u, ok := s.currentUser(r)
	demo := s.demoAllowed(r.Context())
	if !ok {
		writeJSON(w, http.StatusOK, map[string]any{"user": nil, "demo": demo})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"user": view(u), "demo": demo})
}

func (s *Server) login(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Username string `json:"username"`
		Password string `json:"password"`
		Remember bool   `json:"remember"`
	}
	if !decode(w, r, &in) {
		return
	}
	name := strings.ToLower(strings.TrimSpace(in.Username))
	if name == DemoUsername && !s.demoAllowed(r.Context()) {
		writeErr(w, http.StatusForbidden, "el ingreso con datos ficticios está deshabilitado por un administrador")
		return
	}
	ip := clientIP(r)
	if s.Auth.limiter.blocked(name, ip) {
		writeErr(w, http.StatusTooManyRequests, "demasiados intentos fallidos: esperá 15 minutos y volvé a probar")
		return
	}
	u, err := s.Store.GetUser(r.Context(), name)
	if err != nil && !errors.Is(err, store.ErrNotFound) {
		internalErr(w, err)
		return
	}
	hash := dummyHash
	if err == nil {
		hash = u.PasswordHash
	}
	// se verifica siempre, exista o no el usuario, para que el tiempo no revele nada
	okPw := checkPassword(hash, in.Password)
	if err != nil || !okPw || u.Disabled {
		s.Auth.limiter.fail(name, ip)
		slog.Warn("login fallido", "user", name, "ip", ip)
		writeErr(w, http.StatusUnauthorized, "usuario o contraseña incorrectos")
		return
	}
	s.Auth.limiter.reset(name)
	u.LastLogin = time.Now().UTC()
	if err := s.Store.UpdateUser(r.Context(), u); err != nil {
		internalErr(w, err)
		return
	}
	slog.Info("login", "user", name)
	ttl := sessionTTL
	if in.Remember {
		ttl = rememberTTL
	}
	s.setSession(w, r, u, ttl)
	writeJSON(w, http.StatusOK, map[string]any{"user": view(u)})
}

func (s *Server) logout(w http.ResponseWriter, r *http.Request) {
	clearSession(w, r)
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) changePassword(w http.ResponseWriter, r *http.Request) {
	u, _ := userFrom(r.Context())
	if u.Role != model.RoleAdmin && !u.MustChange {
		st, err := s.Store.GetSettings(r.Context())
		if err != nil {
			internalErr(w, err)
			return
		}
		if !st.AllowMemberPasswordChange {
			writeErr(w, http.StatusForbidden, "el cambio de contraseña está deshabilitado para miembros")
			return
		}
	}
	var in struct {
		Current string `json:"current"`
		New     string `json:"new"`
	}
	if !decode(w, r, &in) {
		return
	}
	if !checkPassword(u.PasswordHash, in.Current) {
		writeErr(w, http.StatusBadRequest, "la contraseña actual no es correcta")
		return
	}
	if err := validatePassword(u.Username, in.New); err != nil {
		writeErr(w, http.StatusBadRequest, err.Error())
		return
	}
	if in.New == in.Current {
		writeErr(w, http.StatusBadRequest, "la contraseña nueva tiene que ser distinta de la actual")
		return
	}
	u.PasswordHash = hashPassword(in.New)
	u.MustChange = false
	u.SessionVersion++ // cierra las demás sesiones abiertas
	if err := s.Store.UpdateUser(r.Context(), u); err != nil {
		internalErr(w, err)
		return
	}
	s.setSession(w, r, u, remainingTTL(r))
	writeJSON(w, http.StatusOK, map[string]any{"user": view(u)})
}

// EnsureAdmin crea el primer administrador si todavía no hay usuarios. La contraseña
// es temporal: hay que cambiarla en el primer ingreso.
func EnsureAdmin(ctx context.Context, st store.Store, username, password string) error {
	users, err := st.ListUsers(ctx)
	if err != nil || len(users) > 0 {
		return err
	}
	username = strings.ToLower(strings.TrimSpace(username))
	if !validUsername(username) {
		return fmt.Errorf("ADMIN_USERNAME inválido: %q", username)
	}
	slog.Info("creando el primer administrador", "user", username)
	return st.CreateUser(ctx, model.User{
		Username: username, Name: "Administrador", Role: model.RoleAdmin,
		PasswordHash: hashPassword(password), MustChange: true, CreatedAt: time.Now().UTC(),
	})
}

// remainingTTL devuelve lo que le queda a la sesión actual (mínimo sessionTTL), para
// que al cambiar la contraseña no se pierda el "recordarme" de ese dispositivo.
func remainingTTL(r *http.Request) time.Duration {
	c, err := r.Cookie(sessionCookie)
	if err != nil {
		return sessionTTL
	}
	parts := strings.Split(c.Value, ".")
	if len(parts) != 4 {
		return sessionTTL
	}
	exp, err := strconv.ParseInt(parts[2], 10, 64)
	if left := time.Until(time.Unix(exp, 0)); err == nil && left > sessionTTL {
		return left
	}
	return sessionTTL
}
