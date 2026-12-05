import { fireEvent, render, screen } from '@testing-library/react';
import Navbar from './Navbar';
import { ThemeProvider } from '../../shared/theme/ThemeContext';
import { getUserRole } from '../../shared/auth/JwtUtils';

const mockNavigate = jest.fn();
jest.mock('react-router-dom', () => {
    const mockReact = require('react');
    return {
        useNavigate: () => mockNavigate,
        Link: mockReact.forwardRef(({ to, ...props }, ref) => mockReact.createElement('a', { href: to, ref, ...props })),
    };
});
jest.mock('../../shared/auth/AuthUtils', () => ({
    getAuthToken: () => 'token',
    setAuthToken: () => {},
    subscribeToAuthChanges: () => () => {},
}));
jest.mock('../../shared/auth/JwtUtils', () => ({ getUserRole: jest.fn() }));

const openMenu = (role) => {
    getUserRole.mockReturnValue(role);
    render(<ThemeProvider><Navbar /></ThemeProvider>);
    fireEvent.click(screen.getByRole('button', { name: 'menu' }));
};

beforeEach(() => mockNavigate.mockReset());

test.each(['TEACHER', 'ADMIN'])('a %s finds Game Content under Instructor, and it opens the Content Manager', (role) => {
    openMenu(role);

    fireEvent.click(screen.getByText('Game Content'));

    expect(mockNavigate).toHaveBeenCalledWith('/teacher/content');
});

test('a student has no Game Content link', () => {
    openMenu('STUDENT');

    expect(screen.getByText('Class Challenges')).toBeInTheDocument();
    expect(screen.queryByText('Game Content')).not.toBeInTheDocument();
});
