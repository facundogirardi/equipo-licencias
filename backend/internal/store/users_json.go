package store

import (
	"context"

	"equipo-licencias/internal/model"
)

func (s *JSONStore) userIndex(username string) int {
	key := userKey(username)
	for i, u := range s.data.Users {
		if userKey(u.Username) == key {
			return i
		}
	}
	return -1
}

func (s *JSONStore) ListUsers(_ context.Context) ([]model.User, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return append([]model.User{}, s.data.Users...), nil
}

func (s *JSONStore) GetUser(_ context.Context, username string) (model.User, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if i := s.userIndex(username); i >= 0 {
		return s.data.Users[i], nil
	}
	return model.User{}, ErrNotFound
}

func (s *JSONStore) CreateUser(_ context.Context, u model.User) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.userIndex(u.Username) >= 0 {
		return ErrExists
	}
	u.Username = userKey(u.Username)
	s.data.Users = append(s.data.Users, u)
	return s.save()
}

func (s *JSONStore) UpdateUser(_ context.Context, u model.User) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	i := s.userIndex(u.Username)
	if i < 0 {
		return ErrNotFound
	}
	u.Username = userKey(u.Username)
	s.data.Users[i] = u
	return s.save()
}

func (s *JSONStore) DeleteUser(_ context.Context, username string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	i := s.userIndex(username)
	if i < 0 {
		return ErrNotFound
	}
	s.data.Users = append(s.data.Users[:i], s.data.Users[i+1:]...)
	return s.save()
}
