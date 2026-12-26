package api

import (
	"errors"
	"net/http"
	"sort"
	"strings"
	"time"

	"equipo-licencias/internal/model"
	"equipo-licencias/internal/store"
)

// Usuarios: solo los administradores los gestionan. Un administrador no puede
// borrarse, deshabilitarse ni quitarse el rol a sí mismo, así que siempre queda
// al menos un administrador activo.

func (s *Server) listUsers(w http.ResponseWriter, r *http.Request) {
	users, err := s.Store.ListUsers(r.Context())
	if err != nil {
		internalErr(w, err)
		return
	}
	sort.Slice(users, func(i, j int) bool { return users[i].Username < users[j].Username })
	out := make([]userView, 0, len(users))
	for _, u := range users {
		out = append(out, view(u))
	}
	writeJSON(w, http.StatusOK, out)
}

func validRole(r string) bool { return r == model.RoleAdmin || r == model.RoleMember }

func cleanName(n string) (string, error) {
	n = strings.TrimSpace(n)
	if n == "" {
		return "", errors.New("el nombre es obligatorio")
	}
	if len(n) > 100 {
		return "", errors.New("el nombre es demasiado largo")
	}
	return n, nil
}

func (s *Server) createUser(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Username string `json:"username"`
		Name     string `json:"name"`
		Role     string `json:"role"`
		PersonID string `json:"personId"`
		Password string `json:"password"`
	}
	if !decode(w, r, &in) {
		return
	}
	in.Username = strings.ToLower(strings.TrimSpace(in.Username))
	in.PersonID = strings.TrimSpace(in.PersonID)
	if !validUsername(in.Username) {
		writeErr(w, http.StatusBadRequest, "el usuario debe tener entre 2 y 40 caracteres: letras minúsculas, números, punto, guion o guion bajo")
		return
	}
	name, err := cleanName(in.Name)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err.Error())
		return
	}
	if !validRole(in.Role) {
		writeErr(w, http.StatusBadRequest, "rol inválido")
		return
	}
	if in.PersonID != "" {
		if _, err := s.Store.GetPerson(r.Context(), in.PersonID); err != nil {
			if errors.Is(err, store.ErrNotFound) {
				writeErr(w, http.StatusBadRequest, "la persona vinculada no existe")
				return
			}
			internalErr(w, err)
			return
		}
	}
	if err := validatePassword(in.Username, in.Password); err != nil {
		writeErr(w, http.StatusBadRequest, err.Error())
		return
	}
	u := model.User{
		Username: in.Username, Name: name, Role: in.Role, PersonID: in.PersonID,
		PasswordHash: hashPassword(in.Password), MustChange: true, CreatedAt: time.Now().UTC(),
	}
	if err := s.Store.CreateUser(r.Context(), u); err != nil {
		if errors.Is(err, store.ErrExists) {
			writeErr(w, http.StatusConflict, "ya existe un usuario con ese nombre")
			return
		}
		internalErr(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, view(u))
}

// targetUser busca el usuario del path y verifica que no sea el propio cuando se pide.
func (s *Server) targetUser(w http.ResponseWriter, r *http.Request, notSelf string) (model.User, bool) {
	u, err := s.Store.GetUser(r.Context(), r.PathValue("username"))
	if err != nil {
		storeErr(w, err)
		return model.User{}, false
	}
	if me, _ := userFrom(r.Context()); notSelf != "" && me.Username == u.Username {
		writeErr(w, http.StatusBadRequest, notSelf)
		return model.User{}, false
	}
	return u, true
}

func (s *Server) updateUser(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Name     string `json:"name"`
		Role     string `json:"role"`
		PersonID string `json:"personId"`
		Disabled bool   `json:"disabled"`
	}
	if !decode(w, r, &in) {
		return
	}
	u, ok := s.targetUser(w, r, "")
	if !ok {
		return
	}
	name, err := cleanName(in.Name)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err.Error())
		return
	}
	if !validRole(in.Role) {
		writeErr(w, http.StatusBadRequest, "rol inválido")
		return
	}
	in.PersonID = strings.TrimSpace(in.PersonID)
	if in.PersonID != "" {
		if _, err := s.Store.GetPerson(r.Context(), in.PersonID); err != nil {
			if errors.Is(err, store.ErrNotFound) {
				writeErr(w, http.StatusBadRequest, "la persona vinculada no existe")
				return
			}
			internalErr(w, err)
			return
		}
	}
	if me, _ := userFrom(r.Context()); me.Username == u.Username && (in.Disabled || in.Role != model.RoleAdmin) {
		writeErr(w, http.StatusBadRequest, "no podés quitarte el rol de administrador ni deshabilitarte a vos mismo")
		return
	}
	if in.Disabled && !u.Disabled {
		u.SessionVersion++ // lo saca de inmediato
	}
	u.Name, u.Role, u.PersonID, u.Disabled = name, in.Role, in.PersonID, in.Disabled
	if err := s.Store.UpdateUser(r.Context(), u); err != nil {
		storeErr(w, err)
		return
	}
	writeJSON(w, http.StatusOK, view(u))
}

func (s *Server) resetPassword(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Password string `json:"password"`
	}
	if !decode(w, r, &in) {
		return
	}
	u, ok := s.targetUser(w, r, "para cambiar tu propia contraseña usá «Cambiar contraseña»")
	if !ok {
		return
	}
	if err := validatePassword(u.Username, in.Password); err != nil {
		writeErr(w, http.StatusBadRequest, err.Error())
		return
	}
	u.PasswordHash = hashPassword(in.Password)
	u.MustChange = true
	u.SessionVersion++
	if err := s.Store.UpdateUser(r.Context(), u); err != nil {
		storeErr(w, err)
		return
	}
	s.Auth.limiter.reset(u.Username)
	writeJSON(w, http.StatusOK, view(u))
}

func (s *Server) deleteUser(w http.ResponseWriter, r *http.Request) {
	u, ok := s.targetUser(w, r, "no podés borrar tu propio usuario")
	if !ok {
		return
	}
	if err := s.Store.DeleteUser(r.Context(), u.Username); err != nil {
		storeErr(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
